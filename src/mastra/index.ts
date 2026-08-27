import { Mastra } from "@mastra/core/mastra";
import { recommenderAgent } from "./agents/recommender.js";

export const mastra = new Mastra({
  agents: { recommender: recommenderAgent },
});
