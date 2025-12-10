import { OpenAI } from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";
import prompts from "prompts";
import * as fs from "fs";
import * as path from "path";
import dotenv from "dotenv";

dotenv.config();

const PanelistSchema = z.object({
  title: z.string(),
  focus: z.string(),
});

const PanelistsResponseSchema = z.object({
  panelists: z.array(PanelistSchema),
});

const QuestionsResponseSchema = z.object({
  questions: z.array(z.string()),
});

const PanelResponseSchema = z.object({
  panelist: z.string(),
  answer: z.string(),
});

const DelphiRoundResponseSchema = z.object({
  responses: z.array(PanelResponseSchema),
  summary: z.string(),
});

const ConvergenceAnalysisSchema = z.object({
  convergence_level: z.enum(["high", "medium", "low"]).describe("Level of consensus reached"),
  key_agreements: z.array(z.string()).describe("Main points where panelists agree"),
  key_disagreements: z.array(z.string()).describe("Main points where panelists disagree"),
  evolution_summary: z.string().describe("How answers have evolved from previous round"),
  consensus_trend: z.enum(["increasing", "stable", "decreasing"]).describe("Trend in consensus"),
});

type Panelist = z.infer<typeof PanelistSchema>;
type PanelResponse = z.infer<typeof PanelResponseSchema>;
type QuestionRun = {
  round: number;
  question: string;
  responses: PanelResponse[];
  summary: string;
  convergenceAnalysis?: z.infer<typeof ConvergenceAnalysisSchema>;
};

type FullReport = {
  metadata: {
    timestamp: string;
    totalRounds: number;
    totalQuestions: number;
    totalPanelists: number;
  };
  panelists: {
    originalDrafts: string[];
    polished: Panelist[];
  };
  questions: {
    originalDrafts: string[];
    refined: string[];
  };
  rounds: QuestionRun[];
};

const onCancel = () => {
  console.log("Peruutettu.");
  process.exit(1);
};

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
if (!client.apiKey) {
  throw new Error("OPENAI_API_KEY is not set");
}

async function promptForNumber(message: string, min = 1): Promise<number> {
  const { value } = await prompts(
    {
      type: "number",
      name: "value",
      message,
      min,
      float: false,
      validate: (val: number) => (Number.isInteger(val) && val >= min ? true : `Syötä kokonaisluku >= ${min}`),
    },
    { onCancel }
  );
  return value;
}

async function promptForText(message: string): Promise<string> {
  const { value } = await prompts(
    {
      type: "text",
      name: "value",
      message,
      validate: (val: string) => (val.trim().length ? true : "Syötä jotain."),
    },
    { onCancel }
  );
  return value.trim();
}

async function improvePanelists(drafts: string[]): Promise<Panelist[]> {
  const completion = await client.chat.completions.parse({
    model: "gpt-5-mini",
    
    messages: [
      {
        role: "system",
        content:
          "You polish Delphi panel roles. Return panelists matching the order of the input list.",
      },
      { role: "user", content: JSON.stringify({ drafts }) },
    ],
    response_format: zodResponseFormat(PanelistsResponseSchema, "panelists_response"),
  });

  const message = completion.choices[0]?.message;
  if (!message) {
    throw new Error("No response from OpenAI");
  }

  if (message.refusal) {
    throw new Error(`Model refused: ${message.refusal}`);
  }

  const parsed = message.parsed;
  if (!parsed || !("panelists" in parsed)) {
    throw new Error("Invalid response format from OpenAI");
  }

  return parsed.panelists;
}

async function improveQuestions(drafts: string[]): Promise<string[]> {
  const completion = await client.chat.completions.parse({
    model: "gpt-5-mini",
    messages: [
      {
        role: "system",
        content:
          "You refine Delphi panel questions. Keep the intent but improve clarity and make them concise and pointed.",
      },
      { role: "user", content: JSON.stringify({ drafts }) },
    ],
    response_format: zodResponseFormat(QuestionsResponseSchema, "questions_response"),
  });

  const message = completion.choices[0]?.message;
  if (!message) {
    throw new Error("No response from OpenAI");
  }

  if (message.refusal) {
    throw new Error(`Model refused: ${message.refusal}`);
  }

  const parsed = message.parsed;
  if (!parsed || !("questions" in parsed)) {
    throw new Error("Invalid response format from OpenAI");
  }

  return parsed.questions;
}

async function runQuestionRound(params: {
  panelists: Panelist[];
  question: string;
  round: number;
  priorSummary: string;
}): Promise<{ responses: PanelResponse[]; summary: string }> {
  const systemMessage = params.round === 1
    ? "You simulate an independent-response Delphi round. For each panelist, craft a concise answer (max 80 words) true to their focus. Also add a one-paragraph synthesis."
    : "You simulate a Delphi round where panelists have seen previous responses. Each panelist should consider the prior summary but maintain their perspective. Craft concise answers (max 80 words) that show evolution of thinking. Also add a one-paragraph synthesis.";

  const completion = await client.chat.completions.parse({
    model: "gpt-5-mini",
    messages: [
      {
        role: "system",
        content: systemMessage,
      },
      {
        role: "user",
        content: JSON.stringify({
          panelists: params.panelists,
          question: params.question,
          round: params.round,
          priorSummary: params.priorSummary,
        }),
      },
    ],
    response_format: zodResponseFormat(DelphiRoundResponseSchema, "delphi_round_response"),
  });

  const message = completion.choices[0]?.message;
  if (!message) {
    throw new Error("No response from OpenAI");
  }

  if (message.refusal) {
    throw new Error(`Model refused: ${message.refusal}`);
  }

  const parsed = message.parsed;
  if (!parsed || !("responses" in parsed) || !("summary" in parsed)) {
    throw new Error("Invalid response format from OpenAI");
  }

  return {
    responses: parsed.responses,
    summary: parsed.summary,
  };
}

async function analyzeConvergence(params: {
  question: string;
  currentRound: QuestionRun;
  previousRound?: QuestionRun;
}): Promise<z.infer<typeof ConvergenceAnalysisSchema>> {
  const completion = await client.chat.completions.parse({
    model: "gpt-5-mini",
    messages: [
      {
        role: "system",
        content:
          "You analyze Delphi panel convergence. Assess how panelists are moving towards consensus, identify agreements and disagreements, and describe how answers have evolved.",
      },
      {
        role: "user",
        content: JSON.stringify({
          question: params.question,
          currentRound: params.currentRound,
          previousRound: params.previousRound,
        }),
      },
    ],
    response_format: zodResponseFormat(ConvergenceAnalysisSchema, "convergence_analysis"),
  });

  const message = completion.choices[0]?.message;
  if (!message) {
    throw new Error("No response from OpenAI");
  }

  if (message.refusal) {
    throw new Error(`Model refused: ${message.refusal}`);
  }

  const parsed = message.parsed;
  if (!parsed) {
    throw new Error("Invalid response format from OpenAI");
  }

  return parsed;
}

function generateMarkdownReport(report: FullReport): string {
  const { metadata, panelists, questions, rounds } = report;
  
  let markdown = `# AI Delphi Panel - Raportti\n\n`;
  markdown += `**Luotu:** ${new Date(metadata.timestamp).toLocaleString('fi-FI')}\n`;
  markdown += `**Kierroksia:** ${metadata.totalRounds}\n`;
  markdown += `**Kysymyksiä:** ${metadata.totalQuestions}\n`;
  markdown += `**Paneelisteja:** ${metadata.totalPanelists}\n\n`;
  
  markdown += `---\n\n`;
  
  // Panelistit
  markdown += `## Paneelistit\n\n`;
  panelists.polished.forEach((p, idx) => {
    markdown += `### ${idx + 1}. ${p.title}\n\n`;
    const originalDraft = panelists.originalDrafts[idx] || "Ei saatavilla";
    markdown += `**Alkuperäinen kuvaus:** ${originalDraft}\n\n`;
    markdown += `**Tarkennettu fokus:** ${p.focus}\n\n`;
  });
  
  markdown += `---\n\n`;
  
  // Kysymykset
  markdown += `## Kysymykset\n\n`;
  questions.refined.forEach((q, idx) => {
    markdown += `### Kysymys ${idx + 1}\n\n`;
    const originalDraft = questions.originalDrafts[idx] || "Ei saatavilla";
    markdown += `**Alkuperäinen:** ${originalDraft}\n\n`;
    markdown += `**Tarkennettu:** ${q}\n\n`;
  });
  
  markdown += `---\n\n`;
  
  // Kierrokset
  markdown += `## Kierrokset ja Vastaukset\n\n`;
  
  const questionsByRound = new Map<string, QuestionRun[]>();
  rounds.forEach(round => {
    const key = round.question;
    if (!questionsByRound.has(key)) {
      questionsByRound.set(key, []);
    }
    questionsByRound.get(key)!.push(round);
  });
  
  questionsByRound.forEach((roundsForQuestion, question) => {
    if (!question) return;
    markdown += `### ${question}\n\n`;
    
    roundsForQuestion.forEach(round => {
      markdown += `#### Kierros ${round.round}\n\n`;
      
      markdown += `**Vastaukset:**\n\n`;
      round.responses.forEach(r => {
        markdown += `- **${r.panelist}:** ${r.answer}\n\n`;
      });
      
      markdown += `**Synteesi:**\n\n${round.summary}\n\n`;
      
      if (round.convergenceAnalysis) {
        const analysis = round.convergenceAnalysis;
        markdown += `**Välianalyysi:**\n\n`;
        markdown += `- **Konsensuksen taso:** ${analysis.convergence_level.toUpperCase()}\n`;
        markdown += `- **Konsensuksen kehitys:** ${analysis.consensus_trend}\n\n`;
        
        if (analysis.key_agreements.length > 0) {
          markdown += `**Keskeiset yhteenkuuluvuudet:**\n\n`;
          analysis.key_agreements.forEach((agreement, idx) => {
            markdown += `${idx + 1}. ${agreement}\n`;
          });
          markdown += `\n`;
        }
        
        if (analysis.key_disagreements.length > 0) {
          markdown += `**Keskeiset erimielisyydet:**\n\n`;
          analysis.key_disagreements.forEach((disagreement, idx) => {
            markdown += `${idx + 1}. ${disagreement}\n`;
          });
          markdown += `\n`;
        }
        
        markdown += `**Evoluutio edellisestä kierroksesta:**\n\n${analysis.evolution_summary}\n\n`;
      }
      
      markdown += `---\n\n`;
    });
  });
  
  return markdown;
}

function saveReport(report: FullReport): void {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportDir = path.join(process.cwd(), 'reports');
  
  // Luo reports-kansio jos sitä ei ole
  if (!fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }
  
  // Tallenna JSON
  const jsonPath = path.join(reportDir, `delphi-report-${timestamp}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf-8');
  console.log(`\n✅ Raportti tallennettu JSON-muodossa: ${jsonPath}`);
  
  // Tallenna Markdown
  const markdown = generateMarkdownReport(report);
  const mdPath = path.join(reportDir, `delphi-report-${timestamp}.md`);
  fs.writeFileSync(mdPath, markdown, 'utf-8');
  console.log(`✅ Raportti tallennettu Markdown-muodossa: ${mdPath}`);
}

async function main() {

  const panelistCount = await promptForNumber("Kuinka monta paneelistia?");
  const panelistDrafts: string[] = [];

  for (let i = 1; i <= panelistCount; i++) {
    const draft = await promptForText(`Roolin kuvaus paneelistille ${i}?`);
    panelistDrafts.push(draft);
  }

  console.log("\nTarkennetaan paneelistien rooleja OpenAI:lla...");
  const panelists = await improvePanelists(panelistDrafts);

  const questionDrafts: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const q = await promptForText(`Kysymys ${i} paneelisteille?`);
    questionDrafts.push(q);
  }

  console.log("\nTarkennetaan kysymyksiä OpenAI:lla...");
  const questions = await improveQuestions(questionDrafts);

  // Tallenna alkuperäiset tiedot raporttia varten
  const originalPanelistDrafts = [...panelistDrafts];
  const originalQuestionDrafts = [...questionDrafts];

  const rounds = await promptForNumber("Kuinka monta kierrosta?", 2);

  console.log("\nAjetaan AI Delphi -paneelia...\n");
  const history: QuestionRun[] = [];
  let priorSummary = "";

  for (let round = 1; round <= rounds; round++) {
    console.log(`\n${"=".repeat(60)}`);
    console.log(`Kierros ${round} / ${rounds}`);
    console.log(`${"=".repeat(60)}\n`);

    for (let qIdx = 0; qIdx < questions.length; qIdx++) {
      const question = questions[qIdx];
      if (!question) continue;
      
      console.log(`\nKysymys ${qIdx + 1}/${questions.length}: ${question}`);
      console.log("-".repeat(60));

      const { responses, summary } = await runQuestionRound({
        panelists,
        question,
        round,
        priorSummary,
      });

      const currentRun: QuestionRun = { round, question, responses, summary };
      history.push(currentRun);

      // Näytä vastaukset
      console.log("\nVastaukset:");
      responses.forEach((r) => {
        console.log(`\n  ${r.panelist}:`);
        console.log(`  ${r.answer}`);
      });

      console.log(`\nSynteesi:`);
      console.log(`  ${summary}`);

      // Tee välianalyysi, jos ei ole ensimmäinen kierros
      if (round > 1) {
        const previousRun = history.find(
          (r) => r.round === round - 1 && r.question === question
        );

        if (previousRun) {
          console.log("\n" + "-".repeat(60));
          console.log("VÄLIANALYYSI: Eteneminen kohti konsensusta");
          console.log("-".repeat(60));

          try {
            const analysis = await analyzeConvergence({
              question,
              currentRound: currentRun,
              previousRound: previousRun,
            });

            // Tallenna analyysi kierrokseen
            currentRun.convergenceAnalysis = analysis;

            const convergenceEmoji = {
              high: "✅",
              medium: "⚠️",
              low: "❌",
            };

            const trendEmoji = {
              increasing: "📈",
              stable: "➡️",
              decreasing: "📉",
            };

            console.log(
              `\nKonsensuksen taso: ${convergenceEmoji[analysis.convergence_level]} ${analysis.convergence_level.toUpperCase()}`
            );
            console.log(
              `Konsensuksen kehitys: ${trendEmoji[analysis.consensus_trend]} ${analysis.consensus_trend}`
            );

            if (analysis.key_agreements.length > 0) {
              console.log("\nKeskeiset yhteenkuuluvuudet:");
              analysis.key_agreements.forEach((agreement, idx) => {
                console.log(`  ${idx + 1}. ${agreement}`);
              });
            }

            if (analysis.key_disagreements.length > 0) {
              console.log("\nKeskeiset erimielisyydet:");
              analysis.key_disagreements.forEach((disagreement, idx) => {
                console.log(`  ${idx + 1}. ${disagreement}`);
              });
            }

            console.log(`\nEvoluutio edellisestä kierroksesta:`);
            console.log(`  ${analysis.evolution_summary}`);
          } catch (err) {
            console.error(`\nVirhe välianalyysissä: ${err}`);
          }
        }
      }

      priorSummary = summary;
    }

    // Näytä kierroksen yhteenveto
    if (round < rounds) {
      console.log(`\n${"=".repeat(60)}`);
      console.log(`Kierros ${round} valmis. Siirrytään kierrokseen ${round + 1}...`);
      console.log(`${"=".repeat(60)}\n`);
    }
  }

  console.log("=== AI Delphi Paneeli - Yhteenveto ===");
  console.log("\nPaneelistit:");
  panelists.forEach((p, idx) => {
    console.log(` ${idx + 1}. ${p.title} — ${p.focus}`);
  });

  console.log("\nKysymykset:");
  questions.forEach((q, idx) => console.log(` ${idx + 1}. ${q}`));

  console.log("\nKierrokset:");
  history.forEach((entry) => {
    console.log(`\nKierros ${entry.round} — ${entry.question}`);
    entry.responses.forEach((r) => console.log(` - ${r.panelist}: ${r.answer}`));
    console.log(` Yhteenveto: ${entry.summary}`);
  });

  // Tallenna kattava raportti
  const fullReport: FullReport = {
    metadata: {
      timestamp: new Date().toISOString(),
      totalRounds: rounds,
      totalQuestions: questions.length,
      totalPanelists: panelists.length,
    },
    panelists: {
      originalDrafts: originalPanelistDrafts,
      polished: panelists,
    },
    questions: {
      originalDrafts: originalQuestionDrafts,
      refined: questions,
    },
    rounds: history,
  };

  saveReport(fullReport);
}

main().catch((err) => {
  console.error("Odottamaton virhe:", err);
  process.exit(1);
});
