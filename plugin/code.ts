import { runHost } from "./host";

/** Fillux, plugin main thread: the drawing tool in a large window (host.ts does the work). */
runHost({ name: "Fillux", html: () => __html__ });
