import type { EvidenceItem, StatusInfo } from "./status";

// Shapes returned by the Voltmap API.

export type OperatorRef = { slug?: string; name: string };

export type StationSummary = {
  id: string;
  slug: string;
  name: string;
  operator: OperatorRef | null;
  city?: string;
  lat: number;
  lon: number;
  access: string;
  active: boolean;
  max_kw: number | null;
  types: string[];
  status: string;
  last_known: string | null;
  distance_m?: number;
};

export type Connector = {
  id: string;
  type: string;
  power_kw: number | null;
  quantity: number;
  current: "ac" | "dc" | "unknown";
};

export type Station = {
  id: string;
  slug: string;
  name: string;
  operator: OperatorRef | null;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  lat: number;
  lon: number;
  access: string;
  fee_text?: string;
  active: boolean;
  connectors: Connector[];
  sources: string[];
  quality: number;
  updated_at: string;
  source_updated_at: string | null;
  status: StatusInfo;
  evidence: EvidenceItem[];
};

export type ConnectorType = { code: string; name: string; current: string };

export type Operator = { slug: string; name: string; stations: number };
