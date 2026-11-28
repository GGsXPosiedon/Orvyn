export interface Screenshot {
  name: string;
  data: string;
}

function imageData(source: CanvasImageSource, width: number, height: number) {
  if (!width || !height) throw new Error("The image has no visible pixels.");
  const ratio = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Your browser couldn’t prepare this image.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.86);
}

export async function readScreenshot(file: File): Promise<Screenshot> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG, or WebP image under 12 MB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    return { name: file.name, data: imageData(bitmap, bitmap.width, bitmap.height) };
  } finally {
    bitmap.close();
  }
}

export async function captureScreen(): Promise<Screenshot> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = stream;
  let timer: number | undefined;
  try {
    await Promise.race([
      video.play(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("Capture timed out.")), 5000);
      }),
    ]);
    return { name: "Screen capture", data: imageData(video, video.videoWidth, video.videoHeight) };
  } finally {
    window.clearTimeout(timer);
    stream.getTracks().forEach(track => track.stop());
    video.srcObject = null;
  }
}
