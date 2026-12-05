import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import Select from "../../components/ui/Select/Select";
import Button from "../../components/ui/Button/Button";
import SchemeCard from "../../components/SchemeCard/SchemeCard";
import SchemeSeriesSection from "../../components/SchemeSeriesCard/SchemeSeriesSection";
import { schemesCountLabel } from "../../utils/schemeSeries";

import "../../styles/components/schemes-page.css";

import { listSchemes } from "../../api/schemes";
import { useAuth } from "../../context/CurrentUserContext";

import type {
    LibraryScheme,
    SchemeCategory,
    SchemeSort,
} from "../../types/libraryScheme";

const categoryOptions: { value: SchemeCategory; label: string }[] = [
    { value: "public", label: "Публичные" },
    { value: "mine", label: "Мои" },
    { value: "others", label: "Чужие" },
];

const sortOptions: { value: SchemeSort; label: string }[] = [
    { value: "newest", label: "По дате создания" },
    { value: "popularity", label: "По популярности" },
];

type LoadResult = {
    key: string;
    schemes: LibraryScheme[];
    failed: boolean;
};

/**
 * Каталог схем — отдельных тренировочных схем, не объединённых в
 * программы (в отличие от раздела «Программы»). Открыт и гостям: они
 * видят публичные схемы; «Мои», «Избранные» и создание — для вошедших.
 */
export default function Schemes() {
    const { user } = useAuth();

    const [category, setCategory] = useState<SchemeCategory>("public");
    const [sort, setSort] = useState<SchemeSort>("newest");
    const [favoritesOnly, setFavoritesOnly] = useState(false);

    // Результат помнит, для каких фильтров он получен: пока они не
    // совпадают с выбранными, показываем «Загрузка…», а не старый список.
    const requestKey = `${user?.id ?? "guest"}/${category}/${sort}/${favoritesOnly}`;
    const [result, setResult] = useState<LoadResult | undefined>(undefined);

    // Гость выбрать «Мои» или «Избранные» не может (их нет в интерфейсе),
    // но после выхода из аккаунта значения могли остаться.
    const effectiveCategory: SchemeCategory = user ? category : "public";
    const effectiveFavorites = user ? favoritesOnly : false;

    useEffect(() => {
        let cancelled = false;

        listSchemes({
            category: effectiveCategory,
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
    }, [requestKey, effectiveCategory, sort, effectiveFavorites]);

    const isLoading = result?.key !== requestKey;
    const schemes = isLoading ? [] : (result?.schemes ?? []);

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
                                effectiveFavorites
                                    ? "В избранном по этим фильтрам схем нет."
                                    : effectiveCategory === "mine"
                                      ? "У вас пока нет своих схем."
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
