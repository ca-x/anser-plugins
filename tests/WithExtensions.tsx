// Headless integration entry only. Production hosts load signed packages through NSH.
import { mount } from "nsh";
import { createPreferences } from "./preferences";
import { appWithPreferences } from "./Shell";
import activate from "./addons/statistics/Statistics";
import blink1 from "./addons/blink1/Blink1";
import lazycat from "./addons/lazycat/Lazycat";
import palette from "./addons/palette/Palette";
import reader from "./addons/reader/Reader";
import draft from "./addons/draft/Draft";
import questions from "./addons/questions/Questions";
import player from "./addons/player/Player";

mount(() => {
  const preferences = createPreferences();
  for (const register of [activate, blink1, lazycat, palette, reader, draft, questions, player]) {
    register(preferences.addons.registry.api);
  }
  return appWithPreferences(preferences);
});
