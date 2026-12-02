import { createContext, useContext } from "react";

/**
 * true — конструктор правит схему записи дневника: числа в нём это
 * сделанное, а не задание, поэтому подписи другие и ноль разрешён.
 */
export const SchemeRecordContext = createContext(false);

export function useIsRecord(): boolean {
    return useContext(SchemeRecordContext);
}
