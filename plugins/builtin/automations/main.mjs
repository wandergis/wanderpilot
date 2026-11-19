export function activate(ctx) {
  ctx.commands.handle("automations.open", async () => ({ overlay: "automations" }));

  ctx.commands.handle("automations.run", async ({ args }) => {
    const query = String(args ?? "").trim().toLowerCase();
    if (!query) {
      return { overlay: "automations", toast: "Pick an automation to run" };
    }
    const automations = await ctx.services.automations.list();
    const match =
      automations.find((automation) => automation.id === query) ??
      automations.find((automation) => automation.name.toLowerCase() === query) ??
      automations.find((automation) => automation.name.toLowerCase().includes(query));
    if (!match) throw new Error(`No automation matches "${args}"`);
    const updated = await ctx.services.automations.runNow(match.id);
    const result = updated.find((automation) => automation.id === match.id);
    return {
      toast:
        result?.lastStatus === "error"
          ? `${match.name} failed: ${result.lastText ?? "unknown error"}`
          : `${match.name} finished`,
    };
  });

  ctx.commands.handle("automations.create", async ({ args }) => {
    const input = String(args ?? "").trim();
    if (!input) {
      return { overlay: "automations", toast: "Describe the task you want to automate" };
    }

    // Parse natural language to extract schedule and task description
    const parsed = parseNaturalLanguageTask(input);

    try {
      const list = await ctx.services.automations.create({
        name: parsed.name,
        prompt: parsed.prompt,
        schedule: parsed.schedule,
      });
      const automation = list[list.length - 1];
      return {
        toast: `Created automation "${automation.name}"`,
      };
    } catch (error) {
      throw new Error(
        `Failed to create automation: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  });
}

/**
 * Parses natural language input to extract schedule and task description.
 * Supports patterns like:
 * - "每半小时汇报一下阿里巴巴股价" -> { schedule: { kind: "minutes", every: 30 }, name: "汇报阿里巴巴股价", prompt: "汇报一下阿里巴巴股价" }
 * - "每天早上9点提醒我开会" -> { schedule: { kind: "daily", time: "09:00" }, ... }
 * - "每小时检查一次构建状态" -> { schedule: { kind: "minutes", every: 60 }, ... }
 * - "工作日早上10点发送报告" -> { schedule: { kind: "weekdays", time: "10:00" }, ... }
 */
function parseNaturalLanguageTask(input) {
  let schedule = { kind: "minutes", every: 60 }; // default: every hour
  let taskDescription = input;

  // Time frequency patterns (Chinese)
  const minutePatterns = [
    // "每X分钟", "每半小时", "每X分钟一次"
    /每\s*(\d+)\s*分钟(?:一次)?/,
    /每\s*半\s*小时/, // every half hour = 30 minutes
    /每\s*一刻(?:钟)?/, // every quarter = 15 minutes
  ];

  const hourPatterns = [
    // "每小时", "每X小时"
    /每\s*(\d+)\s*小时(?:一次)?/,
    /每\s*小时(?:一次)?/,
  ];

  const dailyPatterns = [
    // "每天X点", "每天早上X点", "每天下午X点"
    /每天\s*(?:早上|上午)?\s*(\d{1,2})(?:点|:|：)?(\d{1,2})?/,
    /每天\s*(?:下午|傍晚)\s*(\d{1,2})(?:点|:|：)?(\d{1,2})?/,
  ];

  const weekdayPatterns = [
    // "工作日X点", "工作日早上X点"
    /工作日\s*(?:早上|上午)?\s*(\d{1,2})(?:点|:|：)?(\d{1,2})?/,
    /工作日\s*(?:下午|傍晚)\s*(\d{1,2})(?:点|:|：)?(\d{1,2})?/,
  ];

  // Time frequency patterns (English)
  const englishMinutePatterns = [
    /every\s+(\d+)\s+minutes?/i,
    /every\s+half\s+hour/i, // every half hour = 30 minutes
    /every\s+quarter\s+(?:hour)?/i, // every quarter = 15 minutes
  ];

  const englishHourPatterns = [
    /every\s+(\d+)\s+hours?/i,
    /hourly/i,
  ];

  const englishDailyPatterns = [
    /every\s+day\s+(?:at\s+)?(\d{1,2}):?(\d{2})?/i,
    /daily\s+(?:at\s+)?(\d{1,2}):?(\d{2})?/i,
  ];

  const englishWeekdayPatterns = [
    /every\s+weekday\s+(?:at\s+)?(\d{1,2}):?(\d{2})?/i,
    /weekdays\s+(?:at\s+)?(\d{1,2}):?(\d{2})?/i,
  ];

  // Try to match minute patterns (Chinese)
  for (const pattern of minutePatterns) {
    const match = input.match(pattern);
    if (match) {
      if (pattern.source.includes("半")) {
        schedule = { kind: "minutes", every: 30 };
      } else if (pattern.source.includes("一刻")) {
        schedule = { kind: "minutes", every: 15 };
      } else if (match[1]) {
        schedule = { kind: "minutes", every: parseInt(match[1], 10) };
      }
      taskDescription = input.replace(pattern, "").trim();
      break;
    }
  }

  // Try to match hour patterns (Chinese)
  if (schedule.kind === "minutes" && schedule.every === 60) {
    for (const pattern of hourPatterns) {
      const match = input.match(pattern);
      if (match) {
        const hours = match[1] ? parseInt(match[1], 10) : 1;
        schedule = { kind: "minutes", every: hours * 60 };
        taskDescription = input.replace(pattern, "").trim();
        break;
      }
    }
  }

  // Try to match daily patterns (Chinese)
  for (const pattern of dailyPatterns) {
    const match = input.match(pattern);
    if (match) {
      let hours = parseInt(match[1], 10);
      if (pattern.source.includes("下午") || pattern.source.includes("傍晚")) {
        hours += 12;
      }
      const minutes = match[2] ? parseInt(match[2], 10) : 0;
      schedule = { kind: "daily", time: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}` };
      taskDescription = input.replace(pattern, "").trim();
      break;
    }
  }

  // Try to match weekday patterns (Chinese)
  for (const pattern of weekdayPatterns) {
    const match = input.match(pattern);
    if (match) {
      let hours = parseInt(match[1], 10);
      if (pattern.source.includes("下午") || pattern.source.includes("傍晚")) {
        hours += 12;
      }
      const minutes = match[2] ? parseInt(match[2], 10) : 0;
      schedule = { kind: "weekdays", time: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}` };
      taskDescription = input.replace(pattern, "").trim();
      break;
    }
  }

  // Try English patterns
  for (const pattern of englishMinutePatterns) {
    const match = input.match(pattern);
    if (match) {
      if (pattern.source.includes("half")) {
        schedule = { kind: "minutes", every: 30 };
      } else if (pattern.source.includes("quarter")) {
        schedule = { kind: "minutes", every: 15 };
      } else if (match[1]) {
        schedule = { kind: "minutes", every: parseInt(match[1], 10) };
      }
      taskDescription = input.replace(pattern, "").trim();
      break;
    }
  }

  for (const pattern of englishHourPatterns) {
    const match = input.match(pattern);
    if (match) {
      const hours = match[1] ? parseInt(match[1], 10) : 1;
      schedule = { kind: "minutes", every: hours * 60 };
      taskDescription = input.replace(pattern, "").trim();
      break;
    }
  }

  for (const pattern of englishDailyPatterns) {
    const match = input.match(pattern);
    if (match) {
      const hours = parseInt(match[1], 10);
      const minutes = match[2] ? parseInt(match[2], 10) : 0;
      schedule = { kind: "daily", time: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}` };
      taskDescription = input.replace(pattern, "").trim();
      break;
    }
  }

  for (const pattern of englishWeekdayPatterns) {
    const match = input.match(pattern);
    if (match) {
      const hours = parseInt(match[1], 10);
      const minutes = match[2] ? parseInt(match[2], 10) : 0;
      schedule = { kind: "weekdays", time: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}` };
      taskDescription = input.replace(pattern, "").trim();
      break;
    }
  }

  // Clean up the task description
  taskDescription = taskDescription
    .replace(/^(一下|一次|帮我|请)\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

  // Generate a name from the task description
  let name = taskDescription;
  // Truncate long names
  if (name.length > 40) {
    name = name.slice(0, 40) + "...";
  }

  return {
    name,
    prompt: taskDescription,
    schedule,
  };
}
