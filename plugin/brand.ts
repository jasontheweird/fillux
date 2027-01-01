/** The name and mark the plugin window shows; another plugin built on this one sets its own before plugin-ui.ts loads. */
export type Brand = { name: string; mark: string };
let current: Brand = { name: "Fillux", mark: "Fi" };
export const brand = (): Brand => current;
export const setBrand = (b: Brand): void => { current = b; };
