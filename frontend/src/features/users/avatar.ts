export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const MAX_AVATAR_DIMENSION = 4096;
export const AVATAR_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function validateAvatarFile(file: Pick<File, "type" | "size">): string | null {
  if (!AVATAR_MIME_TYPES.includes(file.type)) return "Choose a JPEG, PNG or WebP image.";
  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES)
    return "Choose an image between 1 byte and 2 MiB.";
  return null;
}

export function validateAvatarDimensions(width: number, height: number): string | null {
  if (width <= 0 || height <= 0 || width > MAX_AVATAR_DIMENSION || height > MAX_AVATAR_DIMENSION)
    return "Image dimensions must not exceed 4096 × 4096 pixels.";
  return null;
}

export async function readAvatarPreview(file: File): Promise<string> {
  const error = validateAvatarFile(file);
  if (error) throw new Error(error);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This image could not be decoded.");
  });
  try {
    const dimensionError = validateAvatarDimensions(bitmap.width, bitmap.height);
    if (dimensionError) throw new Error(dimensionError);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("This image could not be read."));
    };
    reader.onerror = () => reject(new Error("This image could not be read."));
    reader.onabort = () => reject(new Error("Image preview was cancelled."));
    reader.readAsDataURL(file);
  });
}

// The API keeps the same URL when replacing an image. Version only server URLs.
export function avatarSource(user: { avatarUrl: string | null; updatedAt?: string }) {
  const url = user.avatarUrl;
  if (!url) return undefined;
  if (!user.updatedAt || !url.startsWith("/api/v1/users/")) return url;
  return `${url}?v=${encodeURIComponent(user.updatedAt)}`;
}
