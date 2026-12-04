"use client";

import { useSyncExternalStore } from "react";
import { isBrandLogoId, type BrandLogoId } from "@/lib/brand-catalog";

const KEY = "dentaya:logo-picker-v1";
const RECENT_LIMIT = 12;
type Preferences = { favorites: BrandLogoId[]; recent: BrandLogoId[] };
const defaults: Preferences = { favorites: [], recent: [] };
const listeners = new Set<() => void>();
let preferences = defaults;
let initialized = false;

function logoList(value: unknown): BrandLogoId[] {
    return Array.isArray(value) ? [...new Set(value.filter(isBrandLogoId))] : [];
}

function read(): Preferences {
    try {
        const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
        return { favorites: logoList(stored?.favorites), recent: logoList(stored?.recent).slice(0, RECENT_LIMIT) };
    } catch {
        return preferences;
    }
}

function get() {
    if (!initialized && typeof window !== "undefined") {
        preferences = read();
        initialized = true;
    }
    return preferences;
}

function sync(event: StorageEvent) {
    if (event.key !== KEY && event.key !== null) return;
    preferences = read();
    listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    if (listeners.size === 1) {
        window.addEventListener("storage", sync);
        preferences = read();
        initialized = true;
    }
    return () => {
        listeners.delete(listener);
        if (!listeners.size) window.removeEventListener("storage", sync);
    };
}

function update(change: (previous: Preferences) => Preferences) {
    preferences = change(get());
    let saved = false;
    try {
        window.localStorage.setItem(KEY, JSON.stringify(preferences));
        saved = true;
    } catch { /* The selection is still available during this session. */ }
    listeners.forEach(listener => listener());
    return saved;
}

export function useBrandPickerPreferences() {
    return useSyncExternalStore(subscribe, get, () => defaults);
}

export function toggleBrandFavorite(id: BrandLogoId) {
    return update(previous => ({
        ...previous,
        favorites: previous.favorites.includes(id) ? previous.favorites.filter(value => value !== id) : [...previous.favorites, id],
    }));
}

export function rememberBrandLogo(id: BrandLogoId) {
    update(previous => ({ ...previous, recent: [id, ...previous.recent.filter(value => value !== id)].slice(0, RECENT_LIMIT) }));
}
