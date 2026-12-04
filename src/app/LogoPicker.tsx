"use client";

import Image from "next/image";
import { useState } from "react";
import { BRAND_FAMILIES, BRAND_FAMILY_IDS, BRAND_LOGOS, BRAND_MATERIALS, type BrandFamilyId, type BrandLogoId } from "@/lib/brand-catalog";
import { useLocale } from "@/lib/i18n";
import { premiumBrandCopy } from "@/lib/i18n/brand";
import UiNode from "@/lib/i18n/UiNode";
import { BRAND_ASSET_VERSION, BrandLogo, chooseBrandLogo, logoFiles, useBrandLogo } from "./BrandLogo";
import { toggleBrandFavorite, useBrandPickerPreferences } from "./brand-picker-preferences";
import "./logo-picker.css";

type Collection = "all" | "favorites" | "recent";
type PreviewSurface = "system" | "light" | "dark";
const logosById = new Map(BRAND_LOGOS.map(logo => [logo.id, logo]));

export default function LogoPicker() {
    const lang = useLocale() === "tr" ? "tr" : "en";
    const copy = premiumBrandCopy(lang);
    const selected = useBrandLogo();
    const selectedLogo = logosById.get(selected)!;
    const { favorites, recent } = useBrandPickerPreferences();
    const [query, setQuery] = useState("");
    const [family, setFamily] = useState<BrandFamilyId | "all">("all");
    const [collection, setCollection] = useState<Collection>("all");
    const [surface, setSurface] = useState<PreviewSurface>("system");
    const [message, setMessage] = useState("");
    const [desktopBusy, setDesktopBusy] = useState(false);
    const selectedIcon = `/logos/${selectedLogo.file}_icon.svg?brand=${BRAND_ASSET_VERSION}`;
    const search = query.trim().toLocaleLowerCase(lang);
    const source = collection === "all" ? BRAND_LOGOS : (collection === "favorites" ? favorites : recent).map(id => logosById.get(id)!);
    const filtered = source.filter(logo => {
        if (family !== "all" && logo.family !== family) return false;
        const words = [logo.id, logo.name[lang], logo.description[lang], BRAND_MATERIALS[logo.material][lang], BRAND_FAMILIES[logo.family][lang]];
        return words.join(" ").toLocaleLowerCase(lang).includes(search);
    });

    function selectLogo(id: BrandLogoId) {
        setMessage(copy.applied(copy.names[id], chooseBrandLogo(id)));
    }

    async function applyDesktopIcon() {
        const desktop = window.dentayaDesktop;
        if (!desktop?.updateDesktopIcon) {
            setMessage(copy.onlyInstalled);
            return;
        }
        setDesktopBusy(true);
        try {
            const result = await desktop.updateDesktopIcon(logoFiles[selected]);
            setMessage(result.message);
        } catch {
            setMessage(copy.desktopError);
        } finally {
            setDesktopBusy(false);
        }
    }

    return <UiNode as="section" className="logo-catalog-picker" aria-label={copy.title} translateChildren={false}>
      <UiNode as="div" className="logo-catalog-preview">
        <UiNode as="div" className="logo-catalog-title">
          <UiNode as="h3">{copy.title}</UiNode>
          <UiNode as="label">
            {copy.surface}
            <UiNode as="select" value={surface} onChange={event => setSurface(event.target.value as PreviewSurface)}>
              <UiNode as="option" value="system">{copy.system}</UiNode>
              <UiNode as="option" value="light">{copy.light}</UiNode>
              <UiNode as="option" value="dark">{copy.dark}</UiNode>
            </UiNode>
          </UiNode>
        </UiNode>
        <UiNode as="div" className="logo-catalog-surfaces">
          <UiNode as="div" className="logo-live-preview" data-preview-surface={surface} aria-label={copy.preview}>
            <BrandLogo width={250} height={60} surface={surface === "system" ? undefined : surface}/>
          </UiNode>
          <UiNode as="figure" className="logo-icon-sample" data-preview-surface={surface}>
            <Image src={selectedIcon} alt="" width={44} height={44}/>
            <UiNode as="figcaption">{copy.desktop}</UiNode>
          </UiNode>
          <UiNode as="figure" className="logo-icon-sample" data-preview-surface={surface}>
            <Image src={selectedIcon} alt="" width={24} height={24}/>
            <UiNode as="figcaption">{copy.taskbar}</UiNode>
          </UiNode>
        </UiNode>
        <UiNode as="div" className="logo-catalog-actions">
          <UiNode as="button" type="button" aria-pressed={favorites.includes(selected)} data-logo-favorite onClick={() => {
              setMessage(toggleBrandFavorite(selected) ? "" : copy.favoritesStorage);
          }}>{copy.favorite}</UiNode>
          <UiNode as="button" type="button" disabled={desktopBusy || selected === "01"} data-logo-default onClick={() => selectLogo("01")}>
            {copy.defaultLogo}
          </UiNode>
          <UiNode as="button" type="button" disabled={desktopBusy} className="desktop-logo-button" onClick={() => void applyDesktopIcon()}>
            {desktopBusy ? copy.savingDesktop : copy.applyDesktop}
          </UiNode>
          <UiNode as="a" download href={`/logos/${selectedLogo.file}${surface === "dark" ? "" : "_light"}.svg`}>
            {copy.downloadVector}
          </UiNode>
          <UiNode as="a" download href={`/brand/lockups/${selectedLogo.file}.png`}>
            {copy.downloadImage}
          </UiNode>
        </UiNode>
        <UiNode as="p" className="brand-premium-status" role="status" aria-live="polite">
          {message || copy.selected(copy.names[selected])}
        </UiNode>
      </UiNode>
      <UiNode as="div" className="logo-catalog-filters">
        <UiNode as="label" className="logo-search">
          {copy.search}
          <UiNode as="input" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={copy.searchHint}/>
        </UiNode>
        <UiNode as="label">
          {copy.family}
          <UiNode as="select" value={family} data-logo-family onChange={event => setFamily(event.target.value as BrandFamilyId | "all")}>
            <UiNode as="option" value="all">{copy.allFamilies}</UiNode>
            {BRAND_FAMILY_IDS.map(id => <UiNode as="option" key={id} value={id}>{BRAND_FAMILIES[id][lang]}</UiNode>)}
          </UiNode>
        </UiNode>
        <UiNode as="label">
          {copy.collection}
          <UiNode as="select" value={collection} data-logo-collection onChange={event => setCollection(event.target.value as Collection)}>
            <UiNode as="option" value="all">{copy.all}</UiNode>
            <UiNode as="option" value="favorites">{copy.favorites}</UiNode>
            <UiNode as="option" value="recent">{copy.recent}</UiNode>
          </UiNode>
        </UiNode>
      </UiNode>
      <UiNode as="p" className="brand-premium-result-count" role="status" aria-live="polite">{filtered.length} / {BRAND_LOGOS.length}</UiNode>
      <UiNode as="div" className="logo-choice-grid" role="group" aria-label={copy.title}>
        {filtered.map(logo => <UiNode as="button" key={logo.id} data-logo-id={logo.id} data-brand-family={logo.family} type="button"
            className="logo-choice" title={logo.description[lang]} aria-pressed={selected === logo.id} disabled={desktopBusy} onClick={() => selectLogo(logo.id)}>
          <UiNode as="span" className="logo-choice-preview" data-preview-surface={surface === "system" ? "light" : surface}>
            <Image src={`/logos/${logo.file}${surface === "dark" ? "" : "_light"}.svg?brand=${BRAND_ASSET_VERSION}`} alt="" width={256} height={56}/>
          </UiNode>
          <UiNode as="span" className="logo-choice-name">{logo.name[lang]}</UiNode>
          <UiNode as="span" className="logo-choice-meta">{BRAND_FAMILIES[logo.family][lang]}</UiNode>
        </UiNode>)}
      </UiNode>
      {!filtered.length && <UiNode as="p" className="brand-premium-empty" role="status">{copy.empty}</UiNode>}
    </UiNode>;
}
