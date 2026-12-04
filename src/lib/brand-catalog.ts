import catalog from "../../electron/brand-catalog.json";
import families from "./brand-families.json";

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";
type NonZeroDigit = Exclude<Digit, "0">;
export type BrandLogoId = `0${NonZeroDigit}` | `${NonZeroDigit}${Digit}` | `1${"0" | "1"}${Digit}` | "120";
export type BrandMaterial = keyof typeof catalog.materials;
export type BrandFamilyId = keyof typeof families;
export const BRAND_FAMILIES = families;
export const BRAND_FAMILY_IDS = Object.keys(families) as BrandFamilyId[];
const familyByLogo = Object.fromEntries(BRAND_FAMILY_IDS.flatMap(family =>
    families[family].logos.map(id => [id, family]),
)) as Record<BrandLogoId, BrandFamilyId>;

// The same committed catalog drives SVG exports and the packaged Electron
// allowlist. Saved IDs 01–18 retain their original file stems.
export const BRAND_ASSET_VERSION = catalog.version;
export const BRAND_LOGOS = catalog.logos.map(logo => ({
    ...logo, id: logo.id as BrandLogoId, material: logo.material as BrandMaterial,
    family: familyByLogo[logo.id as BrandLogoId],
}));
export const BRAND_MATERIALS = catalog.materials;
const logoIds = new Set<string>(BRAND_LOGOS.map(logo => logo.id));
export function isBrandLogoId(value: unknown): value is BrandLogoId {
    return typeof value === "string" && logoIds.has(value);
}
