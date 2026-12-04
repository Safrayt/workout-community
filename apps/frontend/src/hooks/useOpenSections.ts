import { useState } from "react";

const STORAGE_KEY = "user-exercises:open-sections";

function read(): Record<string, boolean> {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {};
    } catch {
        return {};
    }
}

/**
 * Какие разделы человек свернул или развернул сам. Запоминается в браузере,
 * чтобы после перехода на статистику и обратно разделы остались как были.
 */
export function useOpenSections() {
    const [saved, setSaved] = useState(read);

    function isOpen(key: string, byDefault: boolean) {
        return saved[key] ?? byDefault;
    }

    function setOpen(key: string, open: boolean) {
        setSaved((current) => {
            const next = { ...current, [key]: open };

            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            } catch {
                // Хранилище недоступно — помним только до ухода со страницы.
            }

            return next;
        });
    }

    return { isOpen, setOpen };
}
