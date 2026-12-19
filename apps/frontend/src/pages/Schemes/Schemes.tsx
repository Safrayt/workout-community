import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import Select from "../../components/ui/Select/Select";
import Button from "../../components/ui/Button/Button";
import Input from "../../components/ui/Input/Input";
import ViewSwitch from "../../components/ViewSwitch/ViewSwitch";
import SchemeCard from "../../components/SchemeCard/SchemeCard";
import SchemeSeriesSection from "../../components/SchemeSeriesCard/SchemeSeriesSection";
import { schemesCountLabel } from "../../utils/schemeSeries";

import "../../styles/components/schemes-page.css";

import { listSchemes } from "../../api/schemes";
import { useAuth } from "../../context/CurrentUserContext";

import type {
    LibraryScheme,
    SchemeAuthorship,
    SchemeCategory,
    SchemeSort,
} from "../../types/libraryScheme";

const categoryOptions: { value: SchemeCategory; label: string }[] = [
    { value: "all", label: "Все" },
    { value: "public", label: "Публичные" },
    { value: "personal", label: "Личные" },
];

const authorshipOptions: { value: SchemeAuthorship; label: string }[] = [
    { value: "mine", label: "Мои" },
    { value: "others", label: "Чужие" },
];

const sortOptions: { value: SchemeSort; label: string }[] = [
    { value: "newest", label: "По дате создания" },
    { value: "popularity", label: "По популярности" },
];

type SearchBy = "title" | "author";

const searchByOptions: { value: SearchBy; label: string }[] = [
    { value: "title", label: "Название" },
    { value: "author", label: "Автор" },
];

/** Для поиска: без регистра, лишних пробелов и различия «е» и «ё». */
function normalizeSearch(text: string): string {
    return text.trim().toLowerCase().replaceAll("ё", "е");
}

type LoadResult = {
    key: string;
    schemes: LibraryScheme[];
    failed: boolean;
};

/**
 * Каталог схем — отдельных тренировочных схем, не объединённых в
 * программы (в отличие от раздела «Программы»). Открыт и гостям: они
 * видят публичные схемы; «Личные», «Избранные» и создание — для вошедших.
 */
export default function Schemes() {
    const { user } = useAuth();

    const [category, setCategory] = useState<SchemeCategory>("all");
    const [authorship, setAuthorship] = useState<SchemeAuthorship>("others");
    const [query, setQuery] = useState("");
    const [searchBy, setSearchBy] = useState<SearchBy>("title");
    const [sort, setSort] = useState<SchemeSort>("newest");
    const [favoritesOnly, setFavoritesOnly] = useState(false);

    // Результат помнит, для каких фильтров он получен: пока они не
    // совпадают с выбранными, показываем «Загрузка…», а не старый список.
    const requestKey = `${user?.id ?? "guest"}/${category}/${authorship}/${sort}/${favoritesOnly}`;
    const [result, setResult] = useState<LoadResult | undefined>(undefined);

    // Гость выбрать «Все», «Личные» или «Избранные» не может (для него
    // доступны только публичные схемы, а «Все» совпало бы с ними), но по
    // умолчанию выбрано «Все», а после выхода из аккаунта значения могли
    // остаться.
    const effectiveCategory: SchemeCategory = user ? category : "public";
    const effectiveFavorites = user ? favoritesOnly : false;

    // «Авторство» уточняет только личные схемы.
    const showAuthorship = effectiveCategory === "personal";
    const effectiveAuthorship = showAuthorship ? authorship : undefined;

    useEffect(() => {
        let cancelled = false;

        listSchemes({
            category: effectiveCategory,
            authorship: effectiveAuthorship,
            sort,
            favoritesOnly: effectiveFavorites,
        })
            .then((schemes) => {
                if (!cancelled) {
                    setResult({ key: requestKey, schemes, failed: false });
                }
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить схемы:", error);

                if (!cancelled) {
                    setResult({ key: requestKey, schemes: [], failed: true });
                }
            });

        return () => {
            cancelled = true;
        };
    }, [requestKey, effectiveCategory, effectiveAuthorship, sort, effectiveFavorites]);

    const isLoading = result?.key !== requestKey;
    const loadedSchemes = isLoading ? [] : (result?.schemes ?? []);

    // Каталог загружается целиком, поэтому ищем прямо на странице: без
    // запроса к серверу, пока человек печатает.
    const needle = normalizeSearch(query);
    const schemes = needle
        ? loadedSchemes.filter((scheme) =>
              normalizeSearch(
                  searchBy === "title" ? scheme.name : scheme.authorNickname
              ).includes(needle)
          )
        : loadedSchemes;

    const visibleCategories = user
        ? categoryOptions
        : categoryOptions.filter((option) => option.value === "public");

    return (
        <div className="schemes-page">
            <div className="schemes-page__header">
                <h1 className="schemes-page__title">Схемы</h1>

                {
                    user && (
                        <Link to="/schemes/create">
                            <Button type="button" variant="primary">
                                Создать схему
                            </Button>
                        </Link>
                    )
                }
            </div>

            <p className="schemes-page__lead">
                Отдельные тренировочные схемы, не входящие в программы. Их можно
                добавить в избранное, пройти с помощником и прикрепить к записи
                в дневнике.
            </p>

            <SchemeSeriesSection />

            <section
                className="schemes-page__catalog"
                aria-labelledby="all-schemes-title"
            >
                <div className="schemes-page__section-header">
                    <h2 id="all-schemes-title">Все схемы</h2>

                    {
                        !isLoading && !result?.failed && (
                            <span>{schemesCountLabel(schemes.length)}</span>
                        )
                    }
                </div>

                <div className="schemes-page__search">
                    <Input
                        id="scheme-search"
                        type="search"
                        aria-label={
                            searchBy === "title"
                                ? "Поиск схемы по названию"
                                : "Поиск схемы по автору"
                        }
                        placeholder={
                            searchBy === "title"
                                ? "Название схемы"
                                : "Ник автора"
                        }
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                    />

                    <div className="schemes-page__search-by">
                        <ViewSwitch
                            options={searchByOptions}
                            value={searchBy}
                            onChange={setSearchBy}
                            ariaLabel="Где искать"
                        />
                    </div>
                </div>

                <div className="schemes-page__filters">
                    <Select
                        id="scheme-category-filter"
                        label="Категория"
                        value={effectiveCategory}
                        onChange={(event) =>
                            setCategory(event.target.value as SchemeCategory)
                        }
                        options={visibleCategories}
                        hideEmptyOption
                    />

                    {
                        showAuthorship && (
                            <Select
                                id="scheme-authorship-filter"
                                label="Авторство"
                                value={authorship}
                                onChange={(event) =>
                                    setAuthorship(
                                        event.target.value as SchemeAuthorship
                                    )
                                }
                                options={authorshipOptions}
                                hideEmptyOption
                            />
                        )
                    }

                    <Select
                        id="scheme-sort"
                        label="Сортировка"
                        value={sort}
                        onChange={(event) =>
                            setSort(event.target.value as SchemeSort)
                        }
                        options={sortOptions}
                        hideEmptyOption
                    />

                    {
                        user && (
                            <label className="schemes-page__favorites">
                                <input
                                    type="checkbox"
                                    checked={favoritesOnly}
                                    onChange={(event) =>
                                        setFavoritesOnly(event.target.checked)
                                    }
                                />
                                Избранные
                            </label>
                        )
                    }
                </div>

                {
                    isLoading ? (
                        <p className="schemes-page__loading">Загрузка схем…</p>
                    ) : result?.failed ? (
                        <p className="schemes-page__error">
                            Не удалось загрузить схемы. Попробуйте обновить
                            страницу.
                        </p>
                    ) : schemes.length === 0 ? (
                        <p className="schemes-page__empty">
                            {
                                needle
                                    ? `По запросу «${query.trim()}» схем не найдено.`
                                    : effectiveFavorites
                                    ? "В избранном по этим фильтрам схем нет."
                                    : effectiveCategory === "personal"
                                      ? effectiveAuthorship === "others"
                                          ? "Чужих личных схем пока нет."
                                          : "У вас пока нет личных схем."
                                      : "Схем по выбранным фильтрам не найдено."
                            }
                        </p>
                    ) : (
                        <div className="schemes-page__grid">
                            {
                                schemes.map((scheme) => (
                                    <SchemeCard key={scheme.id} scheme={scheme} />
                                ))
                            }
                        </div>
                    )
                }
            </section>
        </div>
    );
}
