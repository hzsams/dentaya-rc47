/** Keep persisted units and cents. Unknown financial values must never appear as zero. */
export function formatCaseAmount(value: number, locale: string, currency: string | undefined) {
    if (!Number.isFinite(value) || !currency || !["TRY", "USD", "EUR"].includes(currency)) return "—";
    return new Intl.NumberFormat(locale, {
        style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
    }).format(value);
}

/** null opens the normal register. Invalid or ambiguous links must not select a different case. */
export function financeCaseParameter(search: string): string | null {
    const ids = new URLSearchParams(search).getAll("case");
    if (!ids.length) return null;
    if (ids.length !== 1 || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(ids[0])) return "";
    return ids[0].toLowerCase();
}
