// The models and effort levels each AI assistant offers, and the ones that are chosen.
export async function list({ cli }) { return { cli, models: [], efforts: [], chosen: { model: null, effort: null }, canType: false }; }
export async function choose() { throw new Error("Not ready yet."); }
