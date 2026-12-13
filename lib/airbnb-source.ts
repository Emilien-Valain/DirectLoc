import { sql } from "drizzle-orm";
import { icalSources } from "@/db/schema";

/** Source iCal dont l'URL pointe vers Airbnb (airbnb.fr, www.airbnb.com, …). */
export const isAirbnbSource = () => sql`${icalSources.url} ~* '^https?://([^/]*\\.)?airbnb\\.'`;
