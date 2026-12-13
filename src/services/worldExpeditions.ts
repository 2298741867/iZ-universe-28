import { CloudNode } from '../types/cloud';
import { telemetry, OtelSpanRecord } from '../telemetry/otel';
import { scoreTelemetryHealth, TensorInferenceResult } from '../ml/tensorflowEngine';

export interface WorldImpulseAction {
  key: 'E' | 'Q' | 'R' | 'Space';
  label: string;
  prompt: string;
}

export interface WorldDestination {
  id: string;
  nodeId: string;
  city: string;
  country: string;
  continent: string;
  terraformRegion: string;
  terraformZone: string;
  coordinatesLabel: string;
  biomeTitle: string;
  summary: string;
  worldPrompt: string;
  impulseActions: WorldImpulseAction[];
}

export interface ExpeditionProvisionReport {
  destination: WorldDestination;
  node: CloudNode;
  traceId: string;
  spanId: string;
  traceparent: string;
  spanDurationMs: number;
  tensorInference: TensorInferenceResult;
  terraformHcl: string;
  provisionedResources: string[];
  recentSpans: OtelSpanRecord[];
}

export const WORLD_DESTINATIONS: WorldDestination[] = [
  {
    id: 'reykjavik-geothermal',
    nodeId: 'edge-reykjavik',
    city: 'Reykjavik',
    country: 'Iceland',
    continent: 'Europe · Arctic Edge',
    terraformRegion: 'europe-north1',
    terraformZone: 'europe-north1-a',
    coordinatesLabel: '64.15° N, 21.94° W',
    biomeTitle: 'Volcanic Basalt Plains & Geothermal Rifts',
    summary: 'Zero-carbon geothermal edge sector powered by sovereign sub-arctic compute spires and auroral upper winds.',
    worldPrompt:
      'Continuous first-person POV cockpit flight glazing rapidly forward across dark volcanic basalt cliffs and steaming geothermal turquoise fissures in Iceland under shimmering green northern lights. Sleek silver Terraform telemetry relay pylons emit cyan beacon beams along the valley ahead. No camera cuts, steady forward glide motion at low altitude with crisp rushing arctic wind, ice crystal crackle, and thruster airburst sound effects.',
    impulseActions: [
      {
        key: 'E',
        label: 'Cyan Antigravity Pulse',
        prompt: 'Trigger a bright cyan radial antigravity shockwave ring outward from the craft ahead, rippling thermal mist across the black volcanic ridge'
      },
      {
        key: 'Q',
        label: 'Climb Above Auroral Cliffs',
        prompt: 'Pitch smoothly upward high above the jagged basalt canyon as glowing green aurora curtains brighten overhead'
      },
      {
        key: 'R',
        label: 'Skim Geothermal Vent',
        prompt: 'Swoop low over billowing white geothermal steam vents and turquoise hot springs with rushing wind gusts'
      },
      {
        key: 'Space',
        label: 'Afterburner Surge',
        prompt: 'Engage twin forward thruster acceleration, surging rapidly along the icy valley toward the distant Terraform spire'
      }
    ]
  },
  {
    id: 'tokyo-bay-grid',
    nodeId: 'aws-ap-northeast1',
    city: 'Tokyo',
    country: 'Japan',
    continent: 'Asia-Pacific',
    terraformRegion: 'asia-northeast1',
    terraformZone: 'asia-northeast1-b',
    coordinatesLabel: '35.68° N, 139.65° E',
    biomeTitle: 'Pacific Skyline & Harbor Telemetry Bridge',
    summary: 'High-density coastal transit corridor linking oceanic cable landings to multi-cloud low-latency towers.',
    worldPrompt:
      'Continuous first-person POV aerial glider sweeping forward over shimmering Tokyo Bay waters toward illuminated glass skyscrapers and a sweeping suspension bridge at twilight. Holographic sky-blue Telemetry waypoint arches hover above the harbor channel. No camera cuts, smooth forward flight velocity with rushing sea breeze and mechanical wingtip airflow sound effects.',
    impulseActions: [
      {
        key: 'E',
        label: 'Telemetry Beacon Scan',
        prompt: 'Project a sweeping sky-blue laser telemetry grid across the bay bridge and glassy skyline towers'
      },
      {
        key: 'Q',
        label: 'Ascend Over Skyline',
        prompt: 'Climb cleanly past upper skyscraper observation decks overlooking the sprawling illuminated metropolis'
      },
      {
        key: 'R',
        label: 'Harbor Canal Dive',
        prompt: 'Bank gently downward to skim just meters above the dark glistening harbor waves under the suspension bridge'
      },
      {
        key: 'Space',
        label: 'Supersonic Corridor',
        prompt: 'Accelerate smoothly straight down the open illuminated bay avenue with streaks of harbor lights rushing past'
      }
    ]
  },
  {
    id: 'council-bluffs-solar',
    nodeId: 'gcp-us-central1',
    city: 'Council Bluffs',
    country: 'United States',
    continent: 'North America',
    terraformRegion: 'us-central1',
    terraformZone: 'us-central1-a',
    coordinatesLabel: '41.26° N, 95.86° W',
    biomeTitle: 'Golden Prairie & Wind-Turbine Compute Plains',
    summary: 'Heartland primary GCP core hub surrounded by vast mirror-glass solar farms and wind corridors.',
    worldPrompt:
      'Continuous first-person POV low-altitude flight gliding smoothly forward across sunlit golden American Midwest plains, winding river bends, towering white wind turbines, and gleaming geometric Terraform solar-compute campus domes during golden hour. No camera cuts, constant forward flight motion with crisp prairie wind gusts and distant turbine blade whoosh sound effects.',
    impulseActions: [
      {
        key: 'E',
        label: 'Neutralize Data Gravity',
        prompt: 'Release a glowing indigo repulsion field shimmer above the solar campus domes, lifting dust motes cleanly off the ground'
      },
      {
        key: 'Q',
        label: 'Soar Over Turbines',
        prompt: 'Gain altitude smoothly above the spinning white wind turbines toward golden sunset clouds'
      },
      {
        key: 'R',
        label: 'Riverbed Terrain Hug',
        prompt: 'Drop lower along the silver winding riverbanks brushing past tall golden grass'
      },
      {
        key: 'Space',
        label: 'Tailwind Boost',
        prompt: 'Burst forward with clean aerodynamic acceleration across the sunlit plain toward the central spire'
      }
    ]
  },
  {
    id: 'dubai-dune-array',
    nodeId: 'edge-dubai',
    city: 'Dubai',
    country: 'United Arab Emirates',
    continent: 'Middle East Edge',
    terraformRegion: 'me-central1',
    terraformZone: 'me-central1-a',
    coordinatesLabel: '25.20° N, 55.27° E',
    biomeTitle: 'Red Sand Dunes & Solar Spire Arches',
    summary: 'Solar-mirrored sovereign edge array spanning sweeping desert ergs and futuristic coastal spires.',
    worldPrompt:
      'Continuous first-person POV skimmer flight gliding smoothly forward across sculpting amber desert sand dunes toward gleaming futuristic mirror-steel towers and concentric solar thermal rings rising out of the desert haze. No camera cuts, constant forward motion with grains of blown sand sliding across dunes and dry desert wind sound effects.',
    impulseActions: [
      {
        key: 'E',
        label: 'Antigravity Sand Wake',
        prompt: 'Ignite an emerald-cyan repulsion wave below the craft, scattering golden desert sand plumes gracefully outward'
      },
      {
        key: 'Q',
        label: 'Apex Spire Climb',
        prompt: 'Ascend smoothly toward the sunlit reflective glass spires towering above the desert skyline'
      },
      {
        key: 'R',
        label: 'Dune Crest Carve',
        prompt: 'Carve close along a sharp sweeping red-gold sand dune crest with fine sand trails swirling'
      },
      {
        key: 'Space',
        label: 'Desert Mach Surge',
        prompt: 'Trigger rapid forward thruster glide across the open dune sea toward the coastal horizon'
      }
    ]
  },
  {
    id: 'st-ghislain-canal',
    nodeId: 'gcp-europe-west1',
    city: 'St. Ghislain',
    country: 'Belgium',
    continent: 'Western Europe',
    terraformRegion: 'europe-west1',
    terraformZone: 'europe-west1-b',
    coordinatesLabel: '50.47° N, 3.82° E',
    biomeTitle: 'Misty Forest Canals & European Mesh Locks',
    summary: 'Ultra-high-consensus European core nestled along emerald canals and historic brick waterways.',
    worldPrompt:
      'Continuous first-person POV aerial glider sweeping forward above misty European cobblestone canals, lush emerald oak forests, and sleek white eco-cooled Terraform relay vaults under crisp dawn sunlight. No camera cuts, smooth forward motion with cool morning breeze and gentle water surface ripple sound effects.',
    impulseActions: [
      {
        key: 'E',
        label: 'Hydro-Mesh Sync Pulse',
        prompt: 'Emit a concentric sky-blue ring across the misty canal surface, illuminating nearby white telemetry relay towers'
      },
      {
        key: 'Q',
        label: 'Break Above Morning Fog',
        prompt: 'Climb cleanly out of the silver morning river mist into brilliant golden dawn sunlight'
      },
      {
        key: 'R',
        label: 'Canal Canopy Skim',
        prompt: 'Glide swiftly just above the reflective canal water framed by overhanging green forest trees'
      },
      {
        key: 'Space',
        label: 'Relay Express Boost',
        prompt: 'Accelerate cleanly forward past canal stone bridges toward the distant European hub dome'
      }
    ]
  },
  {
    id: 'saopaulo-rainforest-ridge',
    nodeId: 'gcp-southamerica-east1',
    city: 'São Paulo',
    country: 'Brazil',
    continent: 'South America',
    terraformRegion: 'southamerica-east1',
    terraformZone: 'southamerica-east1-a',
    coordinatesLabel: '23.55° S, 46.63° W',
    biomeTitle: 'Atlantic Rainforest Serra & Coastal Ridge',
    summary: 'Southern Hemisphere cloud nexus perched between lush emerald tropical cloud forest and bright urban plateaus.',
    worldPrompt:
      'Continuous first-person POV flight gliding smoothly forward over lush emerald green Atlantic tropical rainforest canopy, cascading silver mountain waterfalls, and sunlit plateau telemetry towers in Brazil. No camera cuts, continuous forward speed with tropical canopy wind rustle and distant waterfall mist sound effects.',
    impulseActions: [
      {
        key: 'E',
        label: 'Atmospheric Mist Wave',
        prompt: 'Project a soft glowing teal antigravity pulse over the rainforest treetops, swirling cloud-forest mist upward'
      },
      {
        key: 'Q',
        label: 'Summit Ridge Ascent',
        prompt: 'Rise smoothly above the emerald sierra cliffs with panoramic tropical clouds drifting across peaks'
      },
      {
        key: 'R',
        label: 'Waterfall Gorge Dive',
        prompt: 'Glide downward through a sunlit emerald gorge past roaring silver waterfall spray'
      },
      {
        key: 'Space',
        label: 'Canopy Thrust Surge',
        prompt: 'Surge forward rapidly above the sunlit emerald forest canopy toward the coastal skyline'
      }
    ]
  },
  {
    id: 'sydney-sandstone-harbor',
    nodeId: 'azure-australiaeast',
    city: 'Sydney',
    country: 'Australia',
    continent: 'Oceania',
    terraformRegion: 'australia-southeast1',
    terraformZone: 'australia-southeast1-a',
    coordinatesLabel: '33.87° S, 151.21° E',
    biomeTitle: 'Golden Sandstone Cliffs & Pacific Cove',
    summary: 'Pacific edge gateway anchoring trans-oceanic subsea fiber geodesics along dramatic coastal cliffs.',
    worldPrompt:
      'Continuous first-person POV flight gliding smoothly forward over sparkling turquoise Pacific ocean swells crashing against golden sandstone sea cliffs and a sweeping harbor bay under clear cobalt skies in Australia. White coastal Terraform beacon towers stand on the headland. No camera cuts, steady forward glide with breaking ocean surf and coastal wind sound effects.',
    impulseActions: [
      {
        key: 'E',
        label: 'Oceanic Telemetry Wave',
        prompt: 'Send a luminous turquoise wave pulse shimmering across the blue ocean swells below the craft'
      },
      {
        key: 'Q',
        label: 'Headland Overlook Climb',
        prompt: 'Climb smoothly above the golden sandstone cliffs revealing the sparkling wide Pacific bay'
      },
      {
        key: 'R',
        label: 'Sea-Spray Cliff Hug',
        prompt: 'Sweep rapidly low beside foaming white ocean waves breaking along sunlit rock ledges'
      },
      {
        key: 'Space',
        label: 'Trans-Pacific Boost',
        prompt: 'Engage crisp forward thrust gliding swiftly out over open sparkling ocean waters'
      }
    ]
  }
];

export function buildRegionalTerraformHcl(
  dest: WorldDestination,
  node: CloudNode,
  sectorCleared: number
): string {
  return `# Auto-synthesized Expedition Stack from terraform/main.tf
# Target Region: ${dest.city}, ${dest.country} (${dest.terraformRegion})
# Active Cloud Node: ${node.name} (${node.provider} · ${node.latencyMs}ms)

terraform {
  required_version = ">= 1.5.0"
}

locals {
  expedition_labels = {
    project         = "iz-universe-28-antigravity"
    destination     = "${dest.id}"
    sector_cleared  = "sector-${sectorCleared}"
    telemetry_state = "${node.status}"
  }
}

resource "google_project_service" "telemetry_apis" {
  for_each = toset([
    "cloudtrace.googleapis.com",
    "monitoring.googleapis.com",
    "logging.googleapis.com",
    "telemetry.googleapis.com",
  ])
  project            = "gen-lang-client-0883918808"
  service            = each.value
  disable_on_destroy = false
}

resource "google_storage_bucket" "ml_models" {
  name                        = "iz-universe-28-tf-${dest.id}"
  location                    = "${dest.terraformRegion}"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  labels                      = merge(local.expedition_labels, { component = "tensorflow-ml-models" })
}

resource "google_firebase_hosting_site" "expedition_portal" {
  provider = google-beta
  site_id  = "ag-${dest.id}"
  # Latency: ${node.latencyMs}ms · Throughput: ${node.throughputGbps} Gbps · Graviton: ${node.gravitonFieldStrength}%
}`;
}

export async function provisionWorldExpedition(
  destination: WorldDestination,
  node: CloudNode,
  sectorCleared: number
): Promise<ExpeditionProvisionReport> {
  const startPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const span = telemetry.startSpan('world.terraform.expedition_dispatch', {
    'cloud.region': destination.terraformRegion,
    'cloud.availability_zone': destination.terraformZone,
    'cloud.provider': node.provider,
    'world.destination_id': destination.id,
    'world.city': destination.city,
    'game.sector_cleared': sectorCleared,
    'network.latency_ms': node.latencyMs
  });

  span.addEvent('terraform.variables.bound', {
    region: destination.terraformRegion,
    ml_models_bucket: `iz-universe-28-tf-${destination.id}`
  });

  const solarDriftDays = Math.max(0.1, Number(((100 - node.gravitonFieldStrength) * 0.08).toFixed(2)));
  const uptimePct = node.status === 'healthy' ? 99.95 : node.status === 'degraded' ? 96.2 : 84.5;
  const tensorInference = await scoreTelemetryHealth({
    latencyMs: node.latencyMs,
    uptimePct,
    solarDriftDays,
    covenantSignals: node.repulsionShieldActive ? 9 : 7
  });

  telemetry.recordMetric('world.expedition.latency_ms', node.latencyMs, 'ms', {
    region: destination.terraformRegion,
    node_id: node.id
  });
  telemetry.recordMetric('world.expedition.graviton_strength', node.gravitonFieldStrength, '%', {
    destination: destination.id
  });

  span.addEvent('tensorflow.health.evaluated', {
    backend: tensorInference.backend,
    health_score: tensorInference.healthScore,
    status: tensorInference.status
  });

  const terraformHcl = buildRegionalTerraformHcl(destination, node, sectorCleared);
  const provisionedResources = [
    `google_project_service.telemetry_apis["cloudtrace.googleapis.com"]`,
    `google_project_service.telemetry_apis["monitoring.googleapis.com"]`,
    `google_project_service.telemetry_apis["telemetry.googleapis.com"]`,
    `google_storage_bucket.ml_models (${destination.terraformRegion})`,
    `google_firebase_hosting_site.expedition_portal (${destination.id})`
  ];

  span.addEvent('terraform.plan.ready', {
    resource_count: provisionedResources.length
  });

  span.end({ ok: tensorInference.status !== 'ANOMALY' });
  const endPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    destination,
    node,
    traceId: span.traceId,
    spanId: span.spanId,
    traceparent: span.traceparent,
    spanDurationMs: Math.max(1, Math.round((endPerf - startPerf) * 10) / 10),
    tensorInference,
    terraformHcl,
    provisionedResources,
    recentSpans: [...telemetry.spans.slice(-4)].reverse()
  };
}
