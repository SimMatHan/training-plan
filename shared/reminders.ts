// Påmindelserne som push-notifikationer: hvilke der findes, og hvornår de kommer (dansk tid).
// Uden zod, så frontenden kan importere dem. Afsendelsen står i worker/services/push.ts.
export const REMINDER_KINDS = ['mobilitet', 'vejning', 'test', 'checkin', 'maal'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export interface ReminderDef {
  label: string;
  /** Hvornår, som det vises i Indstillinger. */
  when: string;
  /** Klokkeslæt i minutter efter midnat, dansk tid. */
  at: number;
  /** Kun på disse ugedage (1 = mandag … 7 = søndag). Udeladt: alle dage. */
  days?: readonly number[];
  /** En fast gentagelse, der stopper på enhedens slutdato (repeat_until). */
  repeats: boolean;
}

export const REMINDERS: Record<ReminderKind, ReminderDef> = {
  mobilitet: { label: 'Husk mobilitet', when: 'Kl. 6.00 på dage uden styrketræning', at: 6 * 60, repeats: false },
  vejning: { label: 'Vejning', when: 'Mandag, onsdag og fredag kl. 7.00', at: 7 * 60, days: [1, 3, 5], repeats: true },
  test: { label: 'Mobilitetstest', when: 'Kl. 7.15, når der er gået 14 dage siden sidst', at: 7 * 60 + 15, repeats: true },
  checkin: { label: 'Ugentligt check-in', when: 'Søndag kl. 18.00', at: 18 * 60, days: [7], repeats: true },
  maal: { label: 'Mål og milepæle', when: 'Kl. 9.00, 14 dage og 2 dage før datoen', at: 9 * 60, repeats: false },
};

/** Så mange dage før et mål eller en milepæl kommer der en påmindelse. */
export const GOAL_REMINDER_DAYS = [14, 2] as const;

/** Enhedens valg. `until`: sidste dag for de faste gentagelser, eller null uden slutdato. */
export interface ReminderSettings {
  kinds: ReminderKind[];
  until: string | null;
}

/** Hvad service workeren viser (public/push-sw.js). */
export interface PushMessage {
  title: string;
  body: string;
  /** Siden der åbnes ved tryk. */
  url: string;
  /** Beskeder med samme tag erstatter hinanden på telefonen. */
  tag: string;
}
