import type { ReactNode } from "react";

type SectionProps = {
    title: string;
    children: ReactNode;
    /** 1 — когда это главный заголовок страницы (например, статьи). */
    headingLevel?: 1 | 2;
};

export default function Section({
    title,
    children,
    headingLevel = 2,
}: SectionProps) {
    const Heading = headingLevel === 1 ? "h1" : "h2";

    return (
        <section className="section">
            <Heading className="section__title">{title}</Heading>

            <div className="section__content">
                {children}
            </div>
        </section>
    );
}