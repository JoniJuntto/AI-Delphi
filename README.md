# Delfoi Script

An interactive TypeScript CLI tool that simulates an AI-powered Delphi panel using the OpenAI API. The Delphi method is a structured communication technique that relies on a panel of experts answering questions in multiple rounds, with each round building on the previous responses to reach consensus.

## Features

- **Interactive Panel Setup**: Define panelists with role descriptions that are automatically polished by AI
- **Question Refinement**: Input questions are refined by AI for clarity and precision
- **Multi-Round Simulation**: Run multiple rounds where panelists can see previous responses and evolve their thinking
- **Convergence Analysis**: Automatic analysis of consensus levels, agreements, disagreements, and evolution between rounds
- **Comprehensive Reporting**: Generates detailed reports in both JSON and Markdown formats
- **Structured Output**: Uses Zod schemas for type-safe data validation

## Prerequisites

- Node.js (v14 or higher)
- npm or yarn
- OpenAI API key

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd delfoi-script
```

2. Install dependencies:
```bash
npm install
```

3. Set up environment variables:
Create a `.env` file in the root directory:
```env
OPENAI_API_KEY=your_openai_api_key_here
```

## Usage

### Running the Script

Start the interactive CLI:
```bash
npm start
```

Or build and run:
```bash
npm run build
node dist/index.js
```

### Interactive Flow

1. **Panelist Setup**
   - Enter the number of panelists
   - Provide a role description for each panelist (e.g., "ALAN TUTKIJA", "STARTUP-CEO", "VIRANOMAINEN")
   - The script will use AI to polish and refine these descriptions

2. **Question Setup**
   - Enter 5 questions for the panel
   - Questions are automatically refined by AI for clarity and precision

3. **Round Configuration**
   - Specify the number of rounds (minimum 2)
   - Each round allows panelists to see previous responses and evolve their answers

4. **Execution**
   - The script simulates each round
   - Panelists provide answers (max 80 words each)
   - A synthesis is generated after each round
   - Convergence analysis is performed starting from round 2

5. **Report Generation**
   - Reports are automatically saved to the `reports/` directory
   - Both JSON and Markdown formats are generated
   - Files are timestamped for easy tracking

## Output Format

Reports are saved in the `reports/` directory with timestamps:
- `delphi-report-YYYY-MM-DDTHH-MM-SS-sssZ.json` - Full structured data
- `delphi-report-YYYY-MM-DDTHH-MM-SS-sssZ.md` - Human-readable Markdown report

### Report Contents

- **Metadata**: Timestamp, number of rounds, questions, and panelists
- **Panelists**: Original drafts and polished descriptions with focus areas
- **Questions**: Original drafts and refined versions
- **Rounds**: All responses, summaries, and convergence analyses
- **Convergence Analysis** (from round 2 onwards):
  - Consensus level (high/medium/low)
  - Consensus trend (increasing/stable/decreasing)
  - Key agreements
  - Key disagreements
  - Evolution summary

## Project Structure

```
delfoi-script/
├── src/
│   └── index.ts          # Main application logic
├── dist/                 # Compiled JavaScript output
├── reports/             # Generated reports (created automatically)
├── package.json
├── tsconfig.json
└── README.md
```

## Dependencies

### Runtime Dependencies
- `openai`: OpenAI API client
- `zod`: Schema validation
- `prompts`: Interactive CLI prompts
- `dotenv`: Environment variable management

### Development Dependencies
- `typescript`: TypeScript compiler
- `ts-node`: TypeScript execution
- `@types/node`: Node.js type definitions
- `@types/prompts`: Prompts type definitions

## How It Works

1. **Panelist Refinement**: User-provided panelist descriptions are sent to OpenAI to create polished, focused role definitions
2. **Question Refinement**: Questions are refined for clarity while maintaining their original intent
3. **Round Simulation**: 
   - Round 1: Panelists answer independently
   - Subsequent rounds: Panelists see previous summaries and can evolve their responses
4. **Convergence Analysis**: AI analyzes how panelists are moving toward consensus, identifying agreements and disagreements
5. **Report Generation**: All data is compiled into structured JSON and formatted Markdown reports

## Example Use Cases

- **Research Planning**: Gather expert opinions on research directions
- **Policy Development**: Explore different perspectives on policy questions
- **Product Development**: Get diverse viewpoints on product features or strategies
- **Risk Assessment**: Evaluate risks from multiple stakeholder perspectives
- **Strategic Planning**: Explore strategic options with different expert roles

## Notes

- The script uses the `gpt-5-mini` model from OpenAI
- Each panelist response is limited to 80 words for conciseness
- Convergence analysis is only performed from round 2 onwards
- All prompts and responses are in Finnish (suomi)

## License

ISC
