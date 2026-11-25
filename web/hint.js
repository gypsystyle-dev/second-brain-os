// a message over the screen ("map updated · N nodes"): say(text) puts it into S.say — bar.js shows it as the toast
// #b-toast for C.TOAST_MS (both platforms). The old tips cycle is gone: without a bottom bar it has
// nowhere to live
import { S } from "./state.js";

export function say(text) { S.say = { text }; }
