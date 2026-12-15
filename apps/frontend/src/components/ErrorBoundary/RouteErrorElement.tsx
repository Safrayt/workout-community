import { useEffect } from "react";
import { useRouteError } from "react-router-dom";

import Button from "../ui/Button/Button";
import {
    isChunkLoadError,
    reloadOnceForNewVersion,
} from "../../utils/chunkReload";

import "../../styles/components/error-boundary.css";

/**
 * Экран ошибки для маршрутов (errorElement корневого маршрута).
 * Без него React Router показывает свой технический экран
 * «Unexpected Application Error!» с текстом на английском.
 *
 * Самый частый случай — устаревшая вкладка после обновления сайта
 * (не нашёлся файл страницы, см. utils/chunkReload.ts): тогда
 * страница один раз перезагружается сама, и человек почти ничего не
 * замечает. Если автоматическая перезагрузка не помогла (или ошибка
 * другая) — понятное сообщение и кнопка перезагрузки вручную.
 */
export default function RouteErrorElement() {
    const error = useRouteError();
    const staleVersion = isChunkLoadError(error);

    useEffect(() => {
        console.error("Ошибка маршрута:", error);

        if (staleVersion) {
            reloadOnceForNewVersion();
        }
    }, [error, staleVersion]);

    return (
        <section className="error-boundary">
            <h1 className="error-boundary__title">
                {staleVersion ? "Сайт обновился" : "Что-то пошло не так"}
            </h1>

            <p className="error-boundary__message">
                {staleVersion
                    ? "Вышла новая версия сайта. Перезагрузите страницу, чтобы продолжить."
                    : "Произошла непредвиденная ошибка. Попробуйте перезагрузить страницу — обычно это помогает."}
            </p>

            <Button
                variant="primary"
                onClick={() => window.location.reload()}
            >
                Перезагрузить страницу
            </Button>
        </section>
    );
}
