$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$speechDevice = $null
try {
    $payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
    Add-Type -AssemblyName System.Speech
        $recognizers = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers())
        if ($recognizers.Count -eq 0) {
            throw 'Install a Windows speech recognition language in Settings > Time & language > Speech, then try again.'
        }
        $preferred = @($recognizers | Where-Object { $_.Culture.Name -eq $payload.language })
        $recognizer = if ($preferred.Count) { $preferred[0] } else { $recognizers[0] }
        $speechDevice = New-Object System.Speech.Recognition.SpeechRecognitionEngine($recognizer)
        $speechDevice.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
        $speechDevice.SetInputToDefaultAudioDevice()
        $speechDevice.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(750)
        $null = Register-ObjectEvent -InputObject $speechDevice -EventName SpeechRecognized -SourceIdentifier OrvynSpeech
        $null = Register-ObjectEvent -InputObject $speechDevice -EventName SpeechHypothesized -SourceIdentifier OrvynHypothesis
        $null = Register-ObjectEvent -InputObject $speechDevice -EventName AudioStateChanged -SourceIdentifier OrvynAudio
        $null = Register-ObjectEvent -InputObject $speechDevice -EventName RecognizeCompleted -SourceIdentifier OrvynComplete
        $speechDevice.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
        [Console]::WriteLine('{"state":"listening","hearing":false}')
        [Console]::Out.Flush()
        $segments = New-Object 'System.Collections.Generic.List[string]'
        $silenceStarted = [DateTime]::UtcNow
        $sessionStarted = $silenceStarted
        $hearing = $false
        # Speech activity resets the silence deadline; this is not a three-second recording limit.
        while (([DateTime]::UtcNow - $sessionStarted).TotalSeconds -lt 180) {
            foreach ($item in @(Get-Event | Where-Object { $_.SourceIdentifier -like 'Orvyn*' })) {
                $nextHearing = $hearing
                if ($item.SourceIdentifier -eq 'OrvynSpeech') {
                    if (-not [string]::IsNullOrWhiteSpace($item.SourceEventArgs.Result.Text)) {
                        $segments.Add($item.SourceEventArgs.Result.Text)
                    }
                    $nextHearing = $false
                    $silenceStarted = [DateTime]::UtcNow
                } elseif ($item.SourceIdentifier -eq 'OrvynHypothesis') {
                    $nextHearing = $true
                } elseif ($item.SourceIdentifier -eq 'OrvynAudio') {
                    if ($item.SourceEventArgs.AudioState.ToString() -eq 'Speech') { $nextHearing = $true }
                    if ($item.SourceEventArgs.AudioState.ToString() -eq 'Silence') { $nextHearing = $false }
                }
                if ($nextHearing -ne $hearing -or $item.SourceIdentifier -eq 'OrvynSpeech') {
                    $hearing = $nextHearing
                    if (-not $hearing) { $silenceStarted = [DateTime]::UtcNow }
                    @{ state = 'listening'; hearing = $hearing } | ConvertTo-Json -Compress
                    [Console]::Out.Flush()
                }
                Remove-Event -EventIdentifier $item.EventIdentifier
            }
            if (-not $hearing -and ([DateTime]::UtcNow - $silenceStarted).TotalSeconds -ge 3) { break }
            Start-Sleep -Milliseconds 50
        }
        $speechDevice.RecognizeAsyncStop()
        $null = Wait-Event -SourceIdentifier OrvynComplete -Timeout 2
        foreach ($item in @(Get-Event -SourceIdentifier OrvynSpeech -ErrorAction SilentlyContinue)) {
            if (-not [string]::IsNullOrWhiteSpace($item.SourceEventArgs.Result.Text)) { $segments.Add($item.SourceEventArgs.Result.Text) }
        }
        if ($segments.Count -eq 0) {
            throw 'No speech was recognized. Check your microphone and try again.'
        }
        @{ text = ($segments -join ' ') } | ConvertTo-Json -Compress
} catch {
    $message = 'Could not hear you. Check Windows microphone access, the default input device, and the installed speech language.'
    if ($_.Exception.Message -like 'Install a Windows speech*' -or $_.Exception.Message -like 'No speech was recognized*') {
        $message = $_.Exception.Message
    }
    @{ error = $message; text = '' } | ConvertTo-Json -Compress
} finally {
    Get-EventSubscriber | Where-Object { $_.SourceIdentifier -like 'Orvyn*' } | Unregister-Event -ErrorAction SilentlyContinue
    if ($null -ne $speechDevice) { $speechDevice.Dispose() }
}
