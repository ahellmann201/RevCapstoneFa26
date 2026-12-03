import games from "./games.js";
import ciclopes from "./ciclopes.js";
import account from "./account.js";
import shared from "./shared.js";
import home from "./home.js";
import balls from "./balls.js";
import establishments from "./establishments.js";
import events from "./events.js";
import statistics from "./statistics.js";
import navigation from "./navigation.js";

import analysis from "./analysis.js";

import scheduling from "./scheduling.js";

import pose from "./pose.js";

export default {
    ...pose,
    ...scheduling,
    ...analysis,
    ...games,
    ...ciclopes,
    ...account,
    ...shared,
    ...home,
    ...balls,
    ...establishments,
    ...events,
    ...statistics,
    ...navigation,
};
