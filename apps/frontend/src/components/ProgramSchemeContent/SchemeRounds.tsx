import { Fragment, type ReactNode } from "react";

import type { ProgramBlockItem } from "../../types/program";
import { buildRoundTable, formatRoundLabel } from "../../utils/schemeRounds";
import {
    formatTransitionRest,
    type SchemeViewGroup,
} from "../../utils/schemeView";

type SchemeRoundsProps = {
    group: SchemeViewGroup;
    renderName: (item: ProgramBlockItem) => ReactNode;
    isRecord?: boolean;
};

/** Суперсет или круг на странице схемы: по строке на круг. */
export default function SchemeRounds({
    group,
    renderName,
    isRecord = false,
}: SchemeRoundsProps) {
    const table = buildRoundTable(group, { isRecord });
    const transitionRest =
        group.exercises[group.exercises.length - 1]?.transitionRest;

    const joinNames = (indexes: number[]) =>
        indexes.map((index, position) => (
            <Fragment key={index}>
                {position > 0 && (
                    <span className="program-scheme-content__plus"> + </span>
                )}

                {renderName(
                    group.exercises.find((entry) => entry.index === index)!.item
                )}
            </Fragment>
        ));

    return (
        <>
            <div className="program-scheme-content__rounds">
                <p className="program-scheme-content__rounds-title">
                    {table.title}
                </p>

                <p className="program-scheme-content__rounds-names">
                    {joinNames(group.exercises.map((entry) => entry.index))}
                </p>

                <p className="program-scheme-content__note">{table.legend}</p>

                {
                    table.together.map((indexes) => (
                        <p key={indexes[0]} className="program-scheme-content__note">
                            {joinNames(indexes)} — вместе в одном интервале.
                        </p>
                    ))
                }

                {
                    table.rest && (
                        <p className="program-scheme-content__note">
                            {table.rest}
                        </p>
                    )
                }

                <ol className="program-scheme-content__rounds-list">
                    {
                        table.lines.map((line) => (
                            <li
                                key={line.from}
                                className="program-scheme-content__round"
                            >
                                <span className="program-scheme-content__round-number">
                                    {formatRoundLabel(line, table.unit)}:
                                </span>

                                <span className="program-scheme-content__round-body">
                                    <span className="program-scheme-content__round-values">
                                        {
                                            line.cells.map((cell, column) => (
                                                <span key={column}>
                                                    {column > 0 && (
                                                        <span className="program-scheme-content__plus">+</span>
                                                    )}

                                                    <span
                                                        className="program-scheme-content__round-value"
                                                        style={{ minWidth: `${table.widths[column]}ch` }}
                                                    >
                                                        {cell}
                                                    </span>
                                                </span>
                                            ))
                                        }
                                    </span>

                                    {
                                        line.rest && (
                                            <span className="program-scheme-content__round-rest">
                                                {line.rest}
                                            </span>
                                        )
                                    }
                                </span>
                            </li>
                        ))
                    }
                </ol>

                {
                    group.exercises.map(({ item, index }) =>
                        item.load ? (
                            <p key={index} className="program-scheme-content__description">
                                <strong>{renderName(item)}:</strong> {item.load}
                            </p>
                        ) : null
                    )
                }
            </div>

            {
                transitionRest !== undefined && (
                    <p className="program-scheme-content__transition">
                        {formatTransitionRest(transitionRest)}
                    </p>
                )
            }
        </>
    );
}
