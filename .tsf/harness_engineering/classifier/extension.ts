import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

const extension: ExtensionDef = {
  id: "classifier",
  name: "Classifier model",
  description: "ask_classifier_model: cheap, fast labelling and yes/no checks on the lightweight tiers.",
  tools: (f) => [
    {
      name: "ask_classifier_model",
      description: "Hand a routine judgement to a cheap, fast model: a yes/no check or picking one label for a piece of text. Use it for sorting, filtering and sanity checks over many items instead of spending your own tokens. It sees only the question and the input, so make both self-contained. Not for anything that needs reasoning or tools.",
      parameters: obj(
        {
          question: { type: "string", description: "What to decide, e.g. Is this log line an error?" },
          input: { type: "string", description: "The text to judge." },
          labels: { type: "array", items: { type: "string" }, description: "Allowed answers. Default: yes, no." },
          tier: { type: "string", enum: ["C", "D"], description: "Default from settings (classifier.tier)." },
        },
        ["question", "input"],
      ),
      returns: "{ label: string; confidence: number }",
      execute: (args, ctx) => f.classifier.ask(args, ctx.signal),
    },
  ],
};

export default extension;
