const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp);base64,/;

/** Lee un Blob como data URL. Un tipo que no sea jpeg/png/webp se declara jpeg (la foto sale comprimida como jpeg). */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la foto'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('No se pudo leer la foto'));
        return;
      }
      resolve(
        IMAGE_DATA_URL.test(result) ? result : result.replace(/^data:[^;,]*(;base64)?/, 'data:image/jpeg;base64'),
      );
    };
    reader.readAsDataURL(blob);
  });
}

/** Convierte una data URL base64 en Blob. Lanza si el formato no es válido. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) {
    throw new Error('Foto local inválida');
  }
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: match[1] });
}

export interface ShrunkPhoto {
  blob: Blob;
  width: number;
  height: number;
}

/**
 * Reduce una foto a `maxSide` px de lado mayor y la recomprime en JPEG (respeta la orientación EXIF).
 * Devuelve null si ya cabe. Lanza si no se puede leer o recomprimir.
 */
export async function shrinkPhoto(blob: Blob, maxSide: number, quality: number): Promise<ShrunkPhoto | null> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = maxSide / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo reducir la foto');
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!small) {
      throw new Error('No se pudo reducir la foto');
    }
    return { blob: small, width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

/** Blob de una foto local: la ruta que da la cámara (blob:/http/file) o una data URL ya guardada. */
export async function localPhotoToBlob(url: string): Promise<Blob> {
  if (url.startsWith('data:')) {
    return dataUrlToBlob(url);
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('No se pudo leer la foto');
  }
  return res.blob();
}
