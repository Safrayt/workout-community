import { useState } from "react";

const STORAGE_KEY = "workout-community:run:show-photo";

function readPreference(): boolean {
    try {
        // Сохраняем только явный отказ: по умолчанию фото показываем.
        return window.localStorage.getItem(STORAGE_KEY) !== "off";
    } catch {
        return true;
    }
}

function writePreference(value: boolean): void {
    try {
        if (value) {
            window.localStorage.removeItem(STORAGE_KEY);
        } else {
            window.localStorage.setItem(STORAGE_KEY, "off");
        }
    } catch {
        // Хранилище недоступно — настройка действует до закрытия вкладки.
    }
}

/**
 * Показывать ли фото упражнения в помощнике прохождения схемы.
 *
 * Выбор запоминается в браузере и действует на все прохождения —
 * схем, программ и комплексов, — а не только на текущее.
 */
export function useRunPhotoPreference(): [boolean, (value: boolean) => void] {
    const [showPhoto, setShowPhoto] = useState(readPreference);

    function update(value: boolean) {
        setShowPhoto(value);
        writePreference(value);
    }

    return [showPhoto, update];
}
