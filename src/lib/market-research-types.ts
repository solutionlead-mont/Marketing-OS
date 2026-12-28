export type MarketServiceRow = {
  order: number;
  description: string;
  serviceType: string;
  coverageArea?: string | null;
  languages: string;
  activity: string;
  extraContext?: string | null;
};

export type MarketRequestRow = {
  companyName: string;
  languages: string;
  websiteUrl?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
  socialProofText?: string | null;
  extraContext?: string | null;
  services: MarketServiceRow[];
};

/** Discussion de forum récupérée (Reddit, Stack Exchange, Hacker News…). */
export type ProspectPost = {
  title: string;
  body: string;
  source: string;
  url: string;
  score: number;
  date?: string;
  langue?: string;
};

export type VoiceCollection = {
  posts: ProspectPost[];
  sources: string[];
  notes: string[];
  queries: string[];
};
