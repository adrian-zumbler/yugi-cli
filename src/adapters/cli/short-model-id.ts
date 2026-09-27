/**
 * Display form of a Hugging Face model id, dropping its org prefix (e.g.
 * `Xenova/multilingual-e5-small` -> `multilingual-e5-small`). Only the
 * first `/`-separated segment is dropped; a model id without a slash is
 * returned unchanged.
 */
export function shortModelId(modelId: string): string {
  const slashIndex = modelId.indexOf('/');
  return slashIndex === -1 ? modelId : modelId.slice(slashIndex + 1);
}
