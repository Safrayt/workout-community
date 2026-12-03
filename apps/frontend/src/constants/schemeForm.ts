import type { NewLibraryScheme } from "../types/libraryScheme";

export const MAX_SCHEME_NAME_LENGTH = 120;
export const MAX_SCHEME_DESCRIPTION_LENGTH = 30_000;

export const EMPTY_NEW_LIBRARY_SCHEME: NewLibraryScheme = {
    name: "",
    description: "",
    isPublic: false,
    scheme: { id: "new-scheme", name: "", mode: "auto", blocks: [] },
};
