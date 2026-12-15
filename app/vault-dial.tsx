/**
 * The dial of days: the one instrument on the vault's card.
 *
 * An open ring with a mark at each end. It starts at twelve o'clock, where a
 * small amber dot marks the last "I am here", runs clockwise, and stops a
 * little before twelve o'clock at a hollow plum circle: the moment from which
 * the heir can take the vault. The plum arc covers as much of that way as has
 * passed of the check-in period (`periodPassed` in `vault-view.ts`, a whole
 * number from 0 to 100), so the thin line that is left is the time that is
 * left. Only when the whole period has passed does the arc reach the heir's
 * mark, and the mark is then drawn filled. In the ring's centre the time left
 * is said short ("18", "days left"); under the ring, in full.
 *
 * The arc follows the reading through the ring's own SVG attributes
 * (`pathLength` and `stroke-dasharray`), never through styling written while
 * the page draws. The look of every part is in `globals.css`.
 *
 * {@link StillDial} is the same ring with nothing to measure, for the states of
 * the card that have no reading: it keeps the card's shape and holds one mark
 * in its centre.
 *
 * Pure: no state, no network, no clock.
 */

import type { ReactNode } from 'react';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

import type { TimeLeft } from './vault-view.ts';

/** The ring's own measures, in the units of its drawing (a square of 120). */
const MIDDLE = 60;
const RADIUS = 52;
/** How far round the open ring runs, in degrees clockwise from twelve o'clock: the rest of the turn stays open. */
const SWEEP = 340;
/**
 * The most of the way the arc covers while the heir's moment has not come.
 * With hours or minutes left the reading is 97 to 99 of 100: drawn in full,
 * the arc's round end would touch the heir's mark, as if the time had come.
 */
const MOST_BEFORE_THE_MOMENT = 96;

/** A point on the ring, `degrees` clockwise from twelve o'clock, to three decimals so the server and the browser write the same text. */
function onRing(degrees: number): { readonly x: number; readonly y: number } {
  const turn = (degrees * Math.PI) / 180;
  const rounded = (value: number) => Math.round(value * 1000) / 1000;
  return { x: rounded(MIDDLE + RADIUS * Math.sin(turn)), y: rounded(MIDDLE - RADIUS * Math.cos(turn)) };
}

/** Where the ring starts (the last "I am here") and where it ends (the heir's moment). */
const HERE = onRing(0);
const HEIR = onRing(SWEEP);
/** The open ring as one line, drawn clockwise from the one mark to the other. */
const WAY = `M ${HERE.x} ${HERE.y} A ${RADIUS} ${RADIUS} 0 1 1 ${HEIR.x} ${HEIR.y}`;

/** How much of the way the arc covers for a reading: all of it only when the whole period has passed. */
export function arcDrawn(passed: number): number {
  return passed >= 100 ? 100 : Math.min(passed, MOST_BEFORE_THE_MOMENT);
}

/** The time left, said short for the dial's centre: a figure with its unit, or a few words alone. */
export function dialCentre(left: TimeLeft, locale: Locale): { readonly figure: string | null; readonly words: string } {
  switch (left.kind) {
    case 'come':
      return { figure: null, words: t('vault.dialCome', locale) };
    case 'days':
      return { figure: String(left.count), words: t('vault.dialDays', locale) };
    case 'hours':
      return { figure: String(left.count), words: left.count === 1 ? t('vault.dialHourOne', locale) : t('vault.dialHours', locale) };
    case 'under-an-hour':
      return { figure: null, words: t('vault.dialUnderHour', locale) };
  }
}

export function Dial(props: {
  /** How much of the check-in period has passed: a whole number from 0 to 100. */
  readonly passed: number;
  readonly left: TimeLeft;
  /** The time left in full words, shown under the ring. */
  readonly caption: string;
  readonly locale: Locale;
}) {
  const { passed, locale } = props;
  const centre = dialCentre(props.left, locale);
  const come = passed >= 100;
  return (
    <div className="vault-dial-block">
      <div className="vault-dial">
        <svg
          aria-label={t('vault.periodBar', locale)}
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={passed}
          className="vault-dial-ring"
          role="progressbar"
          viewBox="0 0 120 120"
        >
          <path className="vault-dial-track" d={WAY} />
          <path className="vault-dial-passed" d={WAY} pathLength={100} strokeDasharray={`${arcDrawn(passed)} 100`} />
          <circle className={come ? 'vault-dial-heir vault-dial-heir-come' : 'vault-dial-heir'} cx={HEIR.x} cy={HEIR.y} r={4.5} />
          <circle className="vault-dial-here" cx={HERE.x} cy={HERE.y} r={5} />
        </svg>
        <p aria-hidden="true" className="vault-dial-centre">
          {centre.figure === null ? null : <span className="vault-dial-figure font-heading">{centre.figure}</span>}
          <span className={centre.figure === null ? 'vault-dial-words font-heading' : 'vault-dial-unit'}>{centre.words}</span>
        </p>
      </div>
      <p className="vault-dial-caption">{props.caption}</p>
    </div>
  );
}

/**
 * The ring with nothing to measure: a whole circle, with no marks on it.
 * `ring` is how it is drawn: `empty` (the track alone), `dashed` (a vault
 * that is not there) or `full` (a closed vault). `children` is the one mark
 * in its centre.
 */
export function StillDial({ ring, children }: { readonly ring: 'empty' | 'dashed' | 'full'; readonly children: ReactNode }) {
  return (
    <div className="vault-dial vault-dial-still" data-ring={ring}>
      <svg aria-hidden="true" className="vault-dial-ring" viewBox="0 0 120 120">
        <circle className="vault-dial-track" cx={MIDDLE} cy={MIDDLE} r={RADIUS} />
      </svg>
      <div className="vault-dial-centre">{children}</div>
    </div>
  );
}
