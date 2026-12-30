// The homepage's own type, buttons and cards as inline styles, shared by the door pages (/family-health,
// /my-childs-education, /where-to-start, /free-resources, /meet-camila) so they look like the homepage
// (Camila, 2026-12-29: "I want the brand kit and design to stay intact"). Same colours, same fonts, nothing new.
const CG = "font-family:'Cormorant Garamond', Georgia, serif;";
const EB = "font-family:'EB Garamond', Georgia, serif;";

export const H1 = `${CG}font-weight:500;font-size:clamp(36px, 4.6vw, 60px);line-height:1.1;color:hsl(var(--green-deep))`;
export const H2 = `${CG}font-weight:400;font-size:clamp(28px, 4vw, 44px);line-height:1.15;color:hsl(var(--green-deep))`;
export const H3 = `${CG}font-weight:500;font-size:26px;line-height:1.2;color:hsl(var(--green-deep))`;
export const EYEBROW = `${CG}font-weight:600;font-size:14px;letter-spacing:0.14em;color:hsl(var(--green-mid-ink))`;
export const LEAD = `${EB}font-size:20px;line-height:1.6;color:hsl(var(--ink))`;
export const BODY = `${EB}font-size:18px;line-height:1.65;color:hsl(var(--ink))`;
export const SOFT = `${EB}font-size:17px;line-height:1.6;color:hsl(var(--ink-soft))`;
export const TEXT_LINK = `${EB}font-size:17px;color:hsl(var(--green-deep))`;
const BTN = `${CG}font-weight:600;font-size:17px;letter-spacing:0.04em;padding:14px 28px;border-radius:2px;`;
export const GOLD_BTN = `${BTN}background-color:hsl(var(--honey));color:hsl(var(--footer-bg));border:1px solid hsl(var(--honey))`;
export const GREEN_BTN = `${BTN}background-color:hsl(var(--green-deep));color:hsl(var(--cream));border:1px solid hsl(var(--green-deep))`;
export const LINE_BTN = `${BTN}background-color:transparent;color:hsl(var(--green-deep));border:1px solid hsl(var(--green-deep))`;
export const BTN_CLASS = "inline-flex items-center justify-center text-center min-h-[52px] w-full sm:w-auto";
export const LINK_CLASS = "inline-flex items-center text-center underline underline-offset-4 min-h-[48px]";
export const CARD = "border-radius:4px;border:0.5px solid hsl(var(--sage-border) / 0.6);border-top:3px solid hsl(var(--green-deep));padding:28px";
export const PAD = "padding-top:clamp(44px, 6vw, 88px);padding-bottom:clamp(44px, 6vw, 88px)";
export const RULE = "width:80px;height:2px;background-color:hsl(var(--honey));margin:24px auto";
