/**
 * Заголовок площадки для поиска: «Название: воркаут, улица, дом, город».
 * Виден только во вкладке и поисковикам. Повторяет playground_title из
 * backend/app/seo_meta.py — меняйте оба вместе.
 */
export function playgroundSeoTitle(
    name: string,
    city: string | null | undefined,
    address: string | null | undefined
): string {
    const trimmed = name.trim();
    const parts: string[] = [];

    // Только целое слово: «Дубай» внутри «Дубайской» городом не считается.
    const inName = (part: string) => {
        const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        return new RegExp(
            `(?<![\\p{L}\\d_])${escaped}(?![\\p{L}\\d_])`,
            "iu"
        ).test(trimmed);
    };

    if (!inName("воркаут")) {
        parts.push("воркаут");
    }

    if (address && /[а-яё]/i.test(address)) {
        const street = address
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean)
            .slice(-2);

        parts.push(
            ...street.filter((part) => !inName(part))
        );
    }

    const town = city?.trim();

    if (town && !inName(town)) {
        parts.push(town);
    }

    return parts.length ? `${trimmed}: ${parts.join(", ")}` : trimmed;
}
