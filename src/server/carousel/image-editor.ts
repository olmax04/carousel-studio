// Editing a photo with an image model: one picture and an instruction in, one
// picture out. Scenes (scene-image.ts) never trust the answer as it is: they
// take only the sky and the matte from it, the property stays the photo's.

import { parseDataUrl, SPLIT_TYPES, toDataUrl, type LayerImage } from "../layers.js";
import { GenerationError } from "./generator.js";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = "google/gemini-nano-banana-3";
const TIMEOUT_MS = 180_000;

export interface EditRequest {
  image: LayerImage;
  prompt: string;
  /** Of the answer; the same as the image's. */
  aspectRatio: "4:5" | "4:3";
}

export interface ImageEditor {
  edit(request: EditRequest): Promise<LayerImage>;
}

interface Answer {
  choices?: { message?: { images?: { image_url?: { url?: string } }[] } }[];
  error?: { message?: string };
}

export function createOpenRouterEditor(apiKey: string, fetcher: typeof fetch = fetch): ImageEditor {
  return {
    async edit({ image, prompt, aspectRatio }) {
      let res: Response;
      let body: Answer | null;
      try {
        res = await fetcher(ENDPOINT, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: MODEL,
            modalities: ["image", "text"],
            messages: [{ role: "user", content: [
              { type: "image_url", image_url: { url: toDataUrl(image) } },
              { type: "text", text: prompt },
            ] }],
            image_config: { aspect_ratio: aspectRatio, image_size: "2K" },
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        body = await res.json().catch(() => null) as Answer | null;
      } catch {
        throw new GenerationError("Модель изображений не ответила вовремя. Попробуйте ещё раз.", 502);
      }
      if (!res.ok) {
        console.error("scene image failed", res.status, body?.error?.message);
        if (res.status === 401) throw new GenerationError("Ключ OpenRouter отклонён. Проверьте OPENROUTER_API_KEY.", 503);
        if (res.status === 402) throw new GenerationError("На счёте OpenRouter закончились средства.", 503);
        throw new GenerationError("Модель изображений не справилась с этим фото. Попробуйте ещё раз.", 502);
      }
      const answer = (body?.choices?.[0]?.message?.images ?? [])
        .map((entry) => parseDataUrl(entry.image_url?.url ?? ""))
        .find((item): item is LayerImage => !!item && SPLIT_TYPES.has(item.mime));
      if (!answer) throw new GenerationError("Модель изображений не вернула картинку. Попробуйте ещё раз.", 502);
      return answer;
    },
  };
}
