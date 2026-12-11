import type { APIRoute } from "astro";
import { TOPICS, topicOf } from "../../../data/topics";
import { allPosts, isHidden, topicUrl } from "../../../lib/content";
import type { TopicId } from "../../../lib/content-schemas";
import { writingFeed } from "../../../lib/feed";

/** Full-text RSS per topic (also for a topic without articles yet: an empty, valid feed). */
export function getStaticPaths() {
  return TOPICS.map((topic) => ({ params: { topic: topic.id } }));
}

export const GET: APIRoute = async ({ params }) => {
  const topic = topicOf(params.topic as TopicId);
  const posts = (await allPosts()).filter((p) => !isHidden(p) && p.data.topic === topic.id);
  return writingFeed({
    title: `Timur Manjosov – ${topic.label}`,
    description: topic.description,
    selfPath: `${topicUrl(topic.id)}feed.xml`,
    sitePath: topicUrl(topic.id),
    posts,
  });
};
