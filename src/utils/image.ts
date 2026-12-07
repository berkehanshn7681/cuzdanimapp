export interface ProcessedReceiptImages {
  uploadBase64: string;
  uploadMimeType: string;
  thumbnailDataUrl: string;
}

export async function processReceiptImage(file: File): Promise<ProcessedReceiptImages> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Görsel dosyası okunamadı."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Görsel yüklenemedi. Geçerli bir resim dosyası seçin."));
    image.src = dataUrl;
  });

  const renderResized = (maxEdge: number, quality: number): string => {
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Görsel işleme bağlamı oluşturulamadı.");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", quality);
  };

  // Max 1600px long edge for fast Gemini API transfer
  const uploadDataUrl = renderResized(1600, 0.84);
  const uploadBase64 = uploadDataUrl.split(",")[1] ?? "";

  // Compact thumbnail (max 200px and <= ~40 KB) to store safely in Firestore documents
  let quality = 0.72;
  let edge = 200;
  let thumbnailDataUrl = renderResized(edge, quality);
  const MAX_THUMBNAIL_CHARS = 54000; // ~40 KB binary equivalent in base64 data URL
  while (thumbnailDataUrl.length > MAX_THUMBNAIL_CHARS && quality > 0.3) {
    quality = Math.max(0.3, quality - 0.12);
    thumbnailDataUrl = renderResized(edge, quality);
  }
  if (thumbnailDataUrl.length > MAX_THUMBNAIL_CHARS) {
    edge = 160;
    thumbnailDataUrl = renderResized(edge, 0.45);
  }

  return {
    uploadBase64,
    uploadMimeType: "image/jpeg",
    thumbnailDataUrl,
  };
}
