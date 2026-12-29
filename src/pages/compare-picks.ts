// Which jobs someone chose to compare, kept on this computer so Back and a restart find them again.
import { store } from "../state";
import "./compare.css";

export const readPicks = (person: string): string[] => {
  const v = store.get<unknown>(`compare.${person}`, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
};
export const savePicks = (person: string, keys: string[]) => store.set(`compare.${person}`, keys);
