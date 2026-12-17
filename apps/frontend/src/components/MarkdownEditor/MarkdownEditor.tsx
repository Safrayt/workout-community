import { useRef, useState, type ChangeEvent, type ReactNode } from "react";

import CollapsibleSection from "../ui/CollapsibleSection/CollapsibleSection";
import ViewSwitch from "../ViewSwitch/ViewSwitch";
import LazyMarkdownContent from "../MarkdownContent/LazyMarkdownContent";

import "../../styles/components/markdown-editor.css";

import { MAX_ARTICLE_BODY_LENGTH } from "../../utils/articleForm";
import {
    buildCarouselBlock,
    MAX_CAROUSEL_IMAGES,
    type CarouselImage,
} from "../../utils/articleCarousel";
import { prepareArticleImage } from "../../utils/articleImages";
import {
    insertBlock,
    insertLink,
    normalizeLinkUrl,
    toggleBulletList,
    toggleHeading,
    toggleNumberedList,
    toggleQuote,
    wrapSelection,
    type TextEdit,
} from "../../utils/markdownEdit";

type EditorMode = "write" | "preview";

const MODE_OPTIONS = [
    { value: "write", label: "Редактор" },
    { value: "preview", label: "Предпросмотр" },
] as const;

const IMAGE_ALT_PLACEHOLDER = "описание картинки";

type MarkdownEditorProps = {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;

    /**
     * Загружает картинку на сервер и возвращает её адрес, который
     * редактор вставит в текст (см. uploadArticleImage в api/articles.ts).
     * Нет функции — кнопок «Картинка» и «Карусель» нет (например, у
     * программы, которой ещё не существует: картинки привязаны к ней).
     */
    onUploadImage?: (file: File) => Promise<string>;

    /** Что написать вместо кнопок картинок, если загружать их нельзя. */
    imagesUnavailableHint?: string;

    /** Чьё это описание: влияет на подсказки и вид предпросмотра. */
    kind?: "article" | "program" | "scheme" | "marathon";

    /** Предел длины текста (по умолчанию как у статьи). */
    maxLength?: number;

    error?: string;
    rows?: number;
};

type ToolbarButtonProps = {
    title: string;
    onClick: () => void;
    disabled?: boolean;
    className?: string;
    children: ReactNode;
};

function ToolbarButton({
    title,
    onClick,
    disabled = false,
    className = "",
    children,
}: ToolbarButtonProps) {
    return (
        <button
            type="button"
            className={`markdown-editor__tool ${className}`.trim()}
            title={title}
            aria-label={title}
            disabled={disabled}
            onClick={onClick}
        >
            {children}
        </button>
    );
}

/**
 * Редактор текста статьи в Markdown: поле ввода, панель кнопок
 * (заголовки, выделение, списки, цитата, ссылка, картинка) и вкладка
 * предпросмотра. Текст хранится обычной Markdown-строкой — кнопки лишь
 * вставляют символы разметки в то же поле, поэтому можно писать и
 * руками.
 *
 * Картинка загружается на сервер сразу при выборе файла, а в текст
 * попадает ссылка на неё: ![описание](адрес).
 */
export default function MarkdownEditor({
    id,
    label,
    value,
    onChange,
    onUploadImage,
    imagesUnavailableHint,
    kind = "article",
    maxLength = MAX_ARTICLE_BODY_LENGTH,
    error,
    rows = 22,
}: MarkdownEditorProps) {
    // Описание схемы устроено как описание программы: новая строка —
    // перенос, название вводится отдельным полем.
    const isScheme = kind === "scheme";
    const isMarathon = kind === "marathon";
    const isProgram = kind === "program" || isScheme || isMarathon;
    const subjectTitle = isScheme
        ? "Название схемы"
        : isMarathon
          ? "Название марафона"
          : isProgram
          ? "Название программы"
          : "Название статьи";
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const carouselInputRef = useRef<HTMLInputElement>(null);

    const [mode, setMode] = useState<EditorMode>("write");
    const [isUploading, setIsUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);

    // Поле остаётся в странице и в режиме предпросмотра (просто
    // скрыто), поэтому правки по кнопкам работают от текущего
    // содержимого поля, а не от значения, "застрявшего" в замыкании на
    // время долгой загрузки картинки.
    function applyEdit(
        edit: (text: string, start: number, end: number) => TextEdit
    ) {
        const textarea = textareaRef.current;

        if (!textarea) {
            return;
        }

        const result = edit(
            textarea.value,
            textarea.selectionStart,
            textarea.selectionEnd
        );

        onChange(result.value);

        // Выделение ставим уже после перерисовки, иначе оно
        // отработает по старому, более короткому тексту.
        requestAnimationFrame(() => {
            textarea.focus();
            textarea.setSelectionRange(
                result.selectionStart,
                result.selectionEnd
            );
        });
    }

    function handleLink() {
        const raw = window.prompt("Адрес ссылки (URL):", "https://");
        const url = raw === null ? null : normalizeLinkUrl(raw);

        // "https://" — это подсказка из окошка, которую так и не
        // дописали.
        if (!url || url === "https://") {
            return;
        }

        applyEdit((text, start, end) => insertLink(text, start, end, url));
    }

    async function handleImagePicked(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];

        // Сброс позволяет выбрать тот же файл ещё раз.
        event.target.value = "";

        if (!file) {
            return;
        }

        if (!onUploadImage) {
            return;
        }

        setUploadError(null);
        setIsUploading(true);

        try {
            const prepared = await prepareArticleImage(file);
            const url = await onUploadImage(prepared);

            const block = `![${IMAGE_ALT_PLACEHOLDER}](${url})`;

            // Выделяем описание — его сразу можно заменить своим.
            applyEdit((text, start, end) =>
                insertBlock(text, start, end, block, [
                    2,
                    2 + IMAGE_ALT_PLACEHOLDER.length,
                ])
            );
        } catch (uploadFailure: unknown) {
            console.error("Не удалось загрузить картинку:", uploadFailure);

            setUploadError(
                uploadFailure instanceof Error
                    ? uploadFailure.message
                    : "Не удалось загрузить картинку"
            );
        } finally {
            setIsUploading(false);
        }
    }

    // Карусель: выбранные файлы загружаются по очереди (так не
    // перегружаем сервер и сохраняем порядок), а в текст вставляется
    // один блок со всеми картинками. Если часть файлов не загрузилась,
    // остальные всё равно вставляются, а об ошибке сообщаем.
    async function handleCarouselPicked(event: ChangeEvent<HTMLInputElement>) {
        const picked = Array.from(event.target.files ?? []);

        // Сброс позволяет выбрать те же файлы ещё раз.
        event.target.value = "";

        if (picked.length === 0 || !onUploadImage) {
            return;
        }

        setUploadError(null);

        if (picked.length > MAX_CAROUSEL_IMAGES) {
            setUploadError(
                `В карусель можно добавить не больше ${MAX_CAROUSEL_IMAGES} картинок за раз`
            );

            return;
        }

        setIsUploading(true);

        const uploaded: CarouselImage[] = [];
        const failures: string[] = [];

        for (const file of picked) {
            try {
                const prepared = await prepareArticleImage(file);
                const url = await onUploadImage(prepared);

                uploaded.push({
                    src: url,
                    alt: `${IMAGE_ALT_PLACEHOLDER} ${uploaded.length + 1}`,
                });
            } catch (uploadFailure: unknown) {
                console.error(
                    "Не удалось загрузить картинку:",
                    uploadFailure
                );

                failures.push(
                    `${file.name}: ${
                        uploadFailure instanceof Error
                            ? uploadFailure.message
                            : "не удалось загрузить"
                    }`
                );
            }
        }

        if (uploaded.length > 0) {
            const block = buildCarouselBlock(uploaded);

            applyEdit((text, start, end) =>
                insertBlock(text, start, end, block)
            );
        }

        if (failures.length > 0) {
            setUploadError(
                `Не загружено файлов: ${failures.length}. ${failures.join("; ")}`
            );
        }

        setIsUploading(false);
    }

    const isNearLimit = value.length > maxLength * 0.9;

    // Подсказка про Markdown для тех, кто видит его впервые.
    const cheatSheet = (
        <CollapsibleSection title="Подсказка по разметке">
            <div className="markdown-editor__help">
                <p>
                    {subjectTitle}{" "}
                    вводится отдельным полем, поэтому в тексте начинайте с
                    заголовков второго уровня (<code>##</code>).{" "}
                    {
                        isProgram
                            ? "Новая строка — это перенос строки, пустая строка — новый абзац."
                            : "Абзацы разделяются пустой строкой."
                    }
                </p>

                <pre>{`## Заголовок раздела
### Заголовок поменьше

**жирный**, *курсив*, [текст ссылки](https://…)

- пункт списка
- ещё пункт

1. первый шаг
2. второй шаг

> цитата

| Упражнение | Повторы |
|------------|---------|
| Подтягивания | 5×5 |`}</pre>

                <p>
                    <strong>Видео:</strong> вставьте обычную ссылку на ролик,
                    например <code>[Смотреть разбор](https://youtu.be/…)</code>{" "}
                    — она откроется в новой вкладке.
                </p>

                {
                    onUploadImage && (
                        <>
                            <p>
                                <strong>Картинки</strong> добавляются кнопкой
                                «Картинка»: файл загружается на сайт, а в текст
                                вставляется ссылка на него. Картинки с других
                                сайтов вставить нельзя.
                            </p>

                            <p>
                                <strong>Карусель</strong> — кнопка «Карусель»:
                                выберите сразу несколько файлов (до{" "}
                                {MAX_CAROUSEL_IMAGES}), и в текст вставится блок,
                                который читатели листают. Порядок слайдов —
                                порядок строк в блоке; строки можно менять
                                местами, удалять или добавлять новые картинки
                                внутрь.
                            </p>

                            <pre>{`\`\`\`carousel
![описание](…)
![описание](…)
\`\`\``}</pre>
                        </>
                    )
                }
            </div>
        </CollapsibleSection>
    );

    return (
        <div className="markdown-editor">
            <label htmlFor={id} className="markdown-editor__label">
                {label}
            </label>

            <ViewSwitch
                options={MODE_OPTIONS}
                value={mode}
                onChange={setMode}
                ariaLabel="Режим редактора"
            />

            <div hidden={mode !== "write"}>
                <div
                    className="markdown-editor__toolbar"
                    role="toolbar"
                    aria-label="Форматирование текста"
                >
                    <ToolbarButton
                        title="Заголовок раздела"
                        onClick={() =>
                            applyEdit((text, start, end) =>
                                toggleHeading(text, start, end, 2)
                            )
                        }
                    >
                        H2
                    </ToolbarButton>

                    <ToolbarButton
                        title="Подзаголовок"
                        onClick={() =>
                            applyEdit((text, start, end) =>
                                toggleHeading(text, start, end, 3)
                            )
                        }
                    >
                        H3
                    </ToolbarButton>

                    <ToolbarButton
                        title="Жирный текст"
                        className="markdown-editor__tool--bold"
                        onClick={() =>
                            applyEdit((text, start, end) =>
                                wrapSelection(
                                    text,
                                    start,
                                    end,
                                    "**",
                                    "**",
                                    "жирный текст"
                                )
                            )
                        }
                    >
                        Ж
                    </ToolbarButton>

                    <ToolbarButton
                        title="Курсив"
                        className="markdown-editor__tool--italic"
                        onClick={() =>
                            applyEdit((text, start, end) =>
                                wrapSelection(
                                    text,
                                    start,
                                    end,
                                    "*",
                                    "*",
                                    "курсив"
                                )
                            )
                        }
                    >
                        К
                    </ToolbarButton>

                    <ToolbarButton
                        title="Маркированный список"
                        onClick={() => applyEdit(toggleBulletList)}
                    >
                        • Список
                    </ToolbarButton>

                    <ToolbarButton
                        title="Нумерованный список"
                        onClick={() => applyEdit(toggleNumberedList)}
                    >
                        1. Список
                    </ToolbarButton>

                    <ToolbarButton
                        title="Цитата"
                        onClick={() => applyEdit(toggleQuote)}
                    >
                        Цитата
                    </ToolbarButton>

                    <ToolbarButton title="Ссылка" onClick={handleLink}>
                        Ссылка
                    </ToolbarButton>

                    {
                        onUploadImage && (
                            <>
                                <ToolbarButton
                                    title="Вставить картинку"
                                    disabled={isUploading}
                                    onClick={() => fileInputRef.current?.click()}
                                >
                                    {isUploading ? "Загрузка…" : "Картинка"}
                                </ToolbarButton>

                                <ToolbarButton
                                    title="Вставить карусель из нескольких картинок"
                                    disabled={isUploading}
                                    onClick={() => carouselInputRef.current?.click()}
                                >
                                    {isUploading ? "Загрузка…" : "Карусель"}
                                </ToolbarButton>

                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="markdown-editor__file-input"
                                    onChange={handleImagePicked}
                                />

                                <input
                                    ref={carouselInputRef}
                                    type="file"
                                    multiple
                                    accept="image/jpeg,image/png,image/webp"
                                    className="markdown-editor__file-input"
                                    onChange={handleCarouselPicked}
                                />
                            </>
                        )
                    }
                </div>

                {
                    !onUploadImage && imagesUnavailableHint && (
                        <small className="markdown-editor__hint">
                            {imagesUnavailableHint}
                        </small>
                    )
                }

                <textarea
                    id={id}
                    ref={textareaRef}
                    className={
                        "markdown-editor__textarea" +
                        (error ? " markdown-editor__textarea--error" : "")
                    }
                    value={value}
                    rows={rows}
                    spellCheck
                    aria-invalid={!!error}
                    onChange={(event) => onChange(event.target.value)}
                />
            </div>

            {mode === "preview" && (
                <div className="markdown-editor__preview">
                    {value.trim() ? (
                        <LazyMarkdownContent
                            source={value}
                            preserveLineBreaks={isProgram}
                        />
                    ) : (
                        <p className="markdown-editor__preview-empty">
                            {
                                isScheme
                                    ? "Здесь появится описание схемы, каким его увидят читатели."
                                    : isMarathon
                                    ? "Здесь появится описание марафона, каким его увидят участники."
                                    : isProgram
                                    ? "Здесь появится описание программы, каким его увидят читатели."
                                    : "Здесь появится текст статьи, каким его увидят читатели."
                            }
                        </p>
                    )}
                </div>
            )}

            <div className="markdown-editor__footer">
                {uploadError ? (
                    <small className="markdown-editor__error" role="alert">
                        {uploadError}
                    </small>
                ) : (
                    <span />
                )}

                <small
                    className={
                        "markdown-editor__counter" +
                        (isNearLimit
                            ? " markdown-editor__counter--warning"
                            : "")
                    }
                >
                    {`${value.length.toLocaleString("ru-RU")} / ${maxLength.toLocaleString("ru-RU")}`}
                </small>
            </div>

            {error && (
                <small className="markdown-editor__error" role="alert">
                    {error}
                </small>
            )}

            {cheatSheet}
        </div>
    );
}
