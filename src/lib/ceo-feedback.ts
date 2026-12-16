import { BACKEND_URL, getSessionToken } from "@/auth/backend";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type CeoFeedbackImage = {
  filename: string;
  contentType: string;
  base64: string;
};

export async function submitCeoFeedback(input: {
  message: string;
  name?: string | null;
  email?: string | null;
  image?: CeoFeedbackImage | null;
}): Promise<void> {
  const body: Record<string, string> = {
    message: input.message,
    platform: "web",
  };
  if (input.name?.trim()) body.name = input.name.trim();
  if (input.email?.trim()) body.email = input.email.trim();
  if (input.image) {
    body.imageBase64 = input.image.base64;
    body.imageFilename = input.image.filename;
    body.imageContentType = input.image.contentType;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const token = getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${BACKEND_URL}/ceo-feedback`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (response.status === 201 || response.status === 200) return;

  let message = "Feedback could not be sent. Try again.";
  try {
    const payload = (await response.json()) as { message?: string | string[] };
    if (typeof payload.message === "string" && payload.message) {
      message = payload.message;
    } else if (Array.isArray(payload.message) && payload.message[0]) {
      message = payload.message[0];
    }
  } catch {
    /* keep the fallback */
  }
  throw new Error(message);
}

export async function readFeedbackImage(
  file: File,
): Promise<CeoFeedbackImage> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Image must be a PNG, JPEG, GIF, or WebP file.");
  }
  const allowed = ["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp"];
  if (!allowed.includes(file.type.toLowerCase())) {
    throw new Error("Image must be a PNG, JPEG, GIF, or WebP file.");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("Image must be 5 MB or smaller.");
  }
  const dataUrl = await readAsDataUrl(file);
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] ?? "" : dataUrl;
  if (!base64) throw new Error("That image could not be opened.");
  return {
    filename: file.name || screenshotName(file.type),
    contentType: file.type === "image/jpg" ? "image/jpeg" : file.type,
    base64,
  };
}

export function screenshotName(type: string): string {
  const ext =
    type === "image/jpeg" || type === "image/jpg"
      ? "jpg"
      : type === "image/gif"
        ? "gif"
        : type === "image/webp"
          ? "webp"
          : "png";
  const stamp = new Date()
    .toLocaleString("en-US", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    })
    .replace(",", "")
    .replace(/:/g, ".")
    .replace(/(\d+)\/(\d+)\/(\d+)/, "$3-$1-$2");
  return `Screenshot ${stamp}.${ext}`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("That image could not be opened."));
    };
    reader.onerror = () => reject(new Error("That image could not be opened."));
    reader.readAsDataURL(file);
  });
}
