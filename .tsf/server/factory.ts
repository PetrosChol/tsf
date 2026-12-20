import { VERSION } from "../shared/defaults.ts";
import type { FactoryState } from "../shared/types.ts";
import { loadConfig } from "./config.ts";
import type { Config } from "./config.ts";
import { Db } from "./db.ts";
import { ExtensionRegistry } from "./extensions.ts";
import { Hub } from "./hub.ts";
import { PiRuntime } from "./runtime/pi-runtime.ts";
import type { AgentRuntime } from "./runtime/types.ts";
import { AgentService } from "./services/agent.ts";
import { CronService } from "./services/cron.ts";
import { ClassifierService, ImageService, PulseService } from "./services/extras.ts";
import { JobService } from "./services/jobs.ts";
import { PageService } from "./services/pages.ts";
import { PromptService } from "./services/prompt.ts";
import { SettingsService } from "./services/settings.ts";
import { ComponentService, IdentityService, PreferenceService, UiService } from "./services/small.ts";
import { SubagentService } from "./services/subagents.ts";
import { SummaryService } from "./services/summaries.ts";
import { ThemeService } from "./services/themes.ts";
import { TraceService } from "./services/traces.ts";

export interface FactoryOptions extends Partial<Config> {
  /** Replace the runtime (tests, or another agent SDK). */
  runtime?: (f: Factory) => AgentRuntime;
  mockDelayMs?: number;
}

/**
 * The factory: every service in one place. The HTTP API, the CLI (through the API) and the
 * agent's tools all call these same services. That is "one API for all".
 */
export class Factory {
  config!: Config;
  db!: Db;
  hub!: Hub;
  settings!: SettingsService;
  traces!: TraceService;
  themes!: ThemeService;
  pages!: PageService;
  ui!: UiService;
  components!: ComponentService;
  preferences!: PreferenceService;
  identity!: IdentityService;
  prompt!: PromptService;
  cron!: CronService;
  runtime!: AgentRuntime;
  extensions!: ExtensionRegistry;
  agent!: AgentService;
  summaries!: SummaryService;
  subagents!: SubagentService;
  jobs!: JobService;
  images!: ImageService;
  classifier!: ClassifierService;
  pulse!: PulseService;
  closing = false;

  static async create(options: FactoryOptions = {}): Promise<Factory> {
    const f = new Factory();
    const { runtime, mockDelayMs, ...overrides } = options;
    f.config = loadConfig(overrides);
    f.db = new Db(f.config.dataDir);
    f.hub = new Hub(f.db);
    f.traces = new TraceService(f);
    f.themes = new ThemeService(f);
    f.settings = new SettingsService(f);
    f.pages = new PageService(f);
    f.ui = new UiService(f);
    f.components = new ComponentService(f);
    f.preferences = new PreferenceService(f);
    f.identity = new IdentityService(f);
    f.prompt = new PromptService(f);
    f.cron = new CronService(f);
    f.runtime = runtime
      ? runtime(f)
      : new PiRuntime({ mock: f.config.mock, stack: () => f.settings.all().models.stack, imageModel: () => f.settings.all().models.image, mockDelayMs });
    f.summaries = new SummaryService(f);
    f.subagents = new SubagentService(f);
    f.jobs = new JobService(f);
    f.images = new ImageService(f);
    f.classifier = new ClassifierService(f);
    f.pulse = new PulseService(f);
    f.agent = new AgentService(f);
    f.extensions = new ExtensionRegistry(f);
    await f.extensions.load();
    f.subagents.start();
    f.agent.start();
    f.jobs.start();
    f.cron.start();
    f.pulse.start();
    return f;
  }

  /** Hook for services that react to settings (kept explicit rather than an event bus). */
  onSettingsChanged(path: string): void {
    if (path === "pulse" || path.startsWith("pulse.")) this.pulse?.reschedule();
  }

  state(): FactoryState {
    return {
      version: VERSION,
      mock: this.runtime.mock,
      port: this.config.port,
      workspace: this.config.workspace,
      status: this.agent.getStatus(),
      queue: this.agent.pending(),
      session: this.agent.sessionInfo(),
      settings: this.settings.all(),
      counters: this.agent.getCounters(),
      context: this.agent.contextInfo(),
      pulse: { nextAt: this.pulse.next() },
      identity: { name: this.identity.read() },
      ui: { focus: this.ui.focused() },
      spendToday: this.traces.spendToday(),
    };
  }

  async close(): Promise<void> {
    this.closing = true;
    this.cron.stop();
    this.pulse.stop();
    await this.agent.close();
    await this.subagents.close();
    await this.jobs.close();
    this.hub.closeAll();
    await new Promise((r) => setTimeout(r, 20));
    this.db.close();
  }
}
