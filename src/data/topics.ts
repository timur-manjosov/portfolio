/**
 * The four topics of /writing/<topic>/. Their ids are reserved slugs
 * (src/lib/content-schemas.ts): an article with such a slug fails the
 * build (src/lib/content.ts). A new topic needs an entry here and in
 * TOPIC_IDS, and redirects for nothing (it is new).
 */
import type { TopicId } from "../lib/content-schemas";

export interface Topic {
  id: TopicId;
  label: string;
  description: string;
  /** Articles in this topic are opinion pieces: labelled and dated as such. */
  opinion: boolean;
}

export const TOPICS: Topic[] = [
  {
    id: "mathematics",
    label: "Mathematics",
    description: "Mathematics from my studies and beyond, worked through with code.",
    opinion: false,
  },
  {
    id: "computer-science",
    label: "Computer science",
    description: "Algorithms, complexity and how software behaves, checked by experiment.",
    opinion: false,
  },
  {
    id: "cryptography",
    label: "Cryptography",
    description: "Cryptography and the probability behind protocols, recomputed.",
    opinion: false,
  },
  {
    id: "opinions",
    label: "Opinions",
    description: "Personal opinions, clearly labelled as such and dated.",
    opinion: true,
  },
];

export function topicOf(id: TopicId): Topic {
  const t = TOPICS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown topic ${id}`);
  return t;
}
