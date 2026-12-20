import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

const extension: ExtensionDef = {
  id: "images",
  name: "Images",
  description: "image_create and image_edit: the agent generates and edits images through the configured image model (models.image).",
  tools: (f) => [
    {
      name: "image_create",
      description: "Generate an image from a text prompt. Returns an id and a ref (tsf-image://<id>) to use as an img src in a page. Costs real money per image: make one, look at the result, then decide on more.",
      parameters: obj({ prompt: { type: "string", description: "What the image shows, its style and framing." }, name: { type: "string", description: "Short label for the image." } }, ["prompt"]),
      returns: "{ id: string; ref: string }",
      execute: async ({ prompt, name }, ctx) => {
        const img = await f.images.create(prompt, name, ctx.signal);
        return { id: img.id, ref: img.ref, name: img.name, cost: img.cost };
      },
    },
    {
      name: "image_edit",
      description: "Make a changed version of an existing image. Give the image id (or its tsf-image:// ref) and say what to change. The original is kept; a new id is returned.",
      parameters: obj({ image: { type: "string", description: "Id or ref of the source image." }, prompt: { type: "string", description: "The change to make." }, name: { type: "string" } }, ["image", "prompt"]),
      returns: "{ id: string; ref: string }",
      execute: async ({ image, prompt, name }, ctx) => {
        const img = await f.images.edit(image, prompt, name, ctx.signal);
        return { id: img.id, ref: img.ref, name: img.name, cost: img.cost };
      },
    },
  ],
};

export default extension;
