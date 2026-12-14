/**
 * v11.4.2 (t296u/t297u): "help extend the mesh" defaults, kept pure so the upgrade rules are unit-tested.
 *
 * - New installs: the radio is armed by default and starts right after onboarding, even with no group, so the phone
 *   carries other phones' sealed frames (community relay, already ON by default since v11.2) and extends Bluetooth range.
 * - The user's off switch is respected for good: pressing Stop sets `radioUserStopped`.
 * - Upgrades from 11.4.1 or older (`radioDefaultVersion` missing → 0) are migrated once with `migrateRadioDefault`, which
 *   only changes the setting for people who never had a chance to choose.
 */
export const RADIO_DEFAULT_VERSION = 1;

export interface RadioDefaultState {
  radarArmed: boolean;
  radioUserStopped: boolean;
  radioDefaultVersion: number;
}

export interface RadioMigrationInput extends RadioDefaultState {
  /** The user has at least one real (joined or created) group stored. */
  hasRealGroup: boolean;
}

/**
 * One-time upgrade rule (11.4.1 → 11.4.2):
 * - radio already on → stays on;
 * - radio off but a group exists → in 11.4.1 creating/joining a group always switched the radio on, so "off" here means
 *   the user pressed Stop: keep it off and remember it as their choice;
 * - radio off and no group → the radio could never be started in 11.4.1 (it needed a group), so the user never chose:
 *   apply the new default (on).
 * Already-migrated states are returned unchanged.
 */
export function migrateRadioDefault(input: RadioMigrationInput): RadioDefaultState {
  const { hasRealGroup, ...state } = input;
  if (state.radioDefaultVersion >= RADIO_DEFAULT_VERSION) return state;
  if (state.radarArmed) return { radarArmed: true, radioUserStopped: false, radioDefaultVersion: RADIO_DEFAULT_VERSION };
  if (hasRealGroup) return { radarArmed: false, radioUserStopped: true, radioDefaultVersion: RADIO_DEFAULT_VERSION };
  return { radarArmed: true, radioUserStopped: false, radioDefaultVersion: RADIO_DEFAULT_VERSION };
}

/** Persist merge helper: a stored state from before 11.4.2 has no version → mark it pending (0) and keep its values. */
export function mergeRadioDefaults<T extends Partial<RadioDefaultState>>(persisted: T | undefined | null, current: RadioDefaultState): RadioDefaultState {
  if (!persisted) return { radarArmed: current.radarArmed, radioUserStopped: current.radioUserStopped, radioDefaultVersion: current.radioDefaultVersion };
  const version = typeof persisted.radioDefaultVersion === 'number' ? persisted.radioDefaultVersion : 0;
  return {
    radarArmed: typeof persisted.radarArmed === 'boolean' ? persisted.radarArmed : false,
    radioUserStopped: persisted.radioUserStopped === true,
    radioDefaultVersion: version,
  };
}

/** Should the radio run now? Only after onboarding, when armed and the user has not switched it off. */
export function shouldRunRadio(s: { onboardingComplete: boolean; radarArmed: boolean; radioUserStopped: boolean }): boolean {
  return s.onboardingComplete && s.radarArmed && !s.radioUserStopped;
}
