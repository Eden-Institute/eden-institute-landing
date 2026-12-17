// /podcasts (2026-12-10): one sign-up, tick one or both shows; each show its own Resend segment; the show choice
// stored in Postgres via the source; the Tales & Table Talk welcome only for sign-ups that asked for that show.
import { assertEquals } from "jsr:@std/assert@1";
import { cleanPodcastShows, PODCAST_SHOWS, podcastSegments, podcastSource, sendsTttWelcome, showsFromSource } from "./podcast-shows.ts";

Deno.test("show choice: ccp and/or ttt, each once, fixed order; none named = Tales & Table Talk (older forms)", () => {
  assertEquals(cleanPodcastShows(["ttt", "ccp"]), ["ccp", "ttt"]);
  assertEquals(cleanPodcastShows(["ccp", "ccp"]), ["ccp"]);
  assertEquals(cleanPodcastShows("ccp"), ["ccp"]);
  assertEquals(cleanPodcastShows(["nope"]), ["ttt"]);
  assertEquals(cleanPodcastShows(undefined), ["ttt"]);
  assertEquals(cleanPodcastShows([]), ["ttt"]);
});

Deno.test("the /podcasts source carries the choice into Postgres; every other source is untouched", () => {
  assertEquals(podcastSource("podcasts_page", ["ccp", "ttt"]), "podcasts_page_both");
  assertEquals(podcastSource("podcasts_page", ["ccp"]), "podcasts_page_ccp");
  assertEquals(podcastSource("podcasts_page", ["ttt"]), "podcasts_page_ttt");
  assertEquals(podcastSource("ttt_eden_page", ["ttt"]), "ttt_eden_page");
  assertEquals(podcastSource("podcasts_page", null), "podcasts_page");
  assertEquals(podcastSource(null, ["ccp"]), null);
});

Deno.test("one Resend segment per show; the TTT welcome only when TTT was asked for", () => {
  assertEquals(podcastSegments(["ccp", "ttt"]), ["Podcast: Crunchy Christian Podcast", "Podcast: Tales & Table Talk"]);
  assertEquals(PODCAST_SHOWS.ttt.name, "Tales & Table Talk");
  assertEquals(sendsTttWelcome(["ccp"]), false);
  assertEquals(sendsTttWelcome(["ccp", "ttt"]), true);
  assertEquals(sendsTttWelcome(["ttt"]), true);
  assertEquals(sendsTttWelcome(null), false);
});

Deno.test("the CCP welcome goes to CCP-only sign-ups, as 'Crunchy Christian Podcast'; both = the TTT welcome only", async () => {
  const { sendsCcpWelcome, CCP_SENDER } = await import("./podcast-shows.ts");
  assertEquals(sendsCcpWelcome(["ccp"]), true);
  assertEquals(sendsCcpWelcome(["ccp", "ttt"]), false);
  assertEquals(sendsCcpWelcome(["ttt"]), false);
  assertEquals(sendsCcpWelcome(null), false);
  assertEquals(CCP_SENDER, "Crunchy Christian Podcast <hello@edeninstitute.health>");
});

Deno.test("a stored source reads back as its shows; every older source is Tales & Table Talk", () => {
  assertEquals(showsFromSource("podcasts_page_ccp"), ["ccp"]);
  assertEquals(showsFromSource("podcasts_page_ttt"), ["ttt"]);
  assertEquals(showsFromSource("podcasts_page_both"), ["ccp", "ttt"]);
  assertEquals(showsFromSource("ttt_eden_page"), ["ttt"]);
  assertEquals(showsFromSource("ttt_site"), ["ttt"]);
  assertEquals(showsFromSource(null), ["ttt"]);
  // round trip with what resend-waitlist stores
  for (const shows of [["ccp"], ["ttt"], ["ccp", "ttt"]] as const) {
    assertEquals(showsFromSource(podcastSource("podcasts_page", [...shows]) as string), [...shows]);
  }
});
