import { BRAND_LOGOS, BRAND_MATERIALS, type BrandLogoId } from "../brand-catalog";

const interfaceCopy = {
    tr: {
        title: "DentAYA Logo Koleksiyonu", family: "Logo ailesi", allFamilies: "Tüm aileler", collection: "Koleksiyon",
        all: "Tümü", favorites: "Favoriler", recent: "Son kullanılanlar", search: "Logo ara", searchHint: "Ad, aile veya malzeme",
        preview: "Seçili logo önizlemesi", surface: "Önizleme teması", system: "Uygulama teması", light: "Açık", dark: "Koyu",
        desktop: "Masaüstü", taskbar: "Görev çubuğu", favorite: "Favori", defaultLogo: "Varsayılan logoya dön",
        downloadVector: "SVG indir", downloadImage: "PNG indir",
        applyDesktop: "Masaüstü simgesine uygula", savingDesktop: "Simge güncelleniyor…",
        onlyInstalled: "Bu işlem kurulu Windows DentAYA uygulamasında kullanılabilir.",
        desktopError: "Masaüstü simgesi güncellenemedi.", empty: "Filtrelerle eşleşen logo yok.",
        favoritesStorage: "Favori değişikliği bu oturumda uygulanıyor. Cihaz kaydı kullanılamıyor.",
        selected: (name: string) => `Seçili logo: ${name}`,
        applied: (name: string, saved: boolean) => saved ? `${name} uygulandı ve kaydedildi.` : `${name} uygulandı. Cihaz kaydı kullanılamıyor.`,
    },
    en: {
        title: "DentAYA Logo Collection", family: "Logo family", allFamilies: "All families", collection: "Collection",
        all: "All", favorites: "Favorites", recent: "Recently used", search: "Search logos", searchHint: "Name, family or material",
        preview: "Selected logo preview", surface: "Preview theme", system: "Application theme", light: "Light", dark: "Dark",
        desktop: "Desktop", taskbar: "Taskbar", favorite: "Favorite", defaultLogo: "Restore default logo",
        downloadVector: "Download SVG", downloadImage: "Download PNG",
        applyDesktop: "Apply to desktop icon", savingDesktop: "Updating icon…",
        onlyInstalled: "This action is available in installed DentAYA for Windows.",
        desktopError: "Could not update the desktop icon.", empty: "No logos match the filters.",
        favoritesStorage: "The favorite changed for this session. Device storage is unavailable.",
        selected: (name: string) => `Selected logo: ${name}`,
        applied: (name: string, saved: boolean) => saved ? `${name} applied and saved.` : `${name} applied. Device storage is unavailable.`,
    },
};

function copy(locale: "tr" | "en") {
    return {
        ...interfaceCopy[locale],
        names: Object.fromEntries(BRAND_LOGOS.map(logo => [logo.id, logo.name[locale]])) as Record<BrandLogoId, string>,
        descriptions: Object.fromEntries(BRAND_LOGOS.map(logo => [logo.id, logo.description[locale]])) as Record<BrandLogoId, string>,
        materials: Object.fromEntries(Object.values(BRAND_MATERIALS).map(material => [material.tr, material[locale]])) as Record<string, string>,
    };
}
const tr = copy("tr"), en = copy("en");
export function premiumBrandCopy(locale: string) { return locale === "tr" ? tr : en; }
export function brandLogoDescription(id: BrandLogoId) { return tr.descriptions[id]; }
