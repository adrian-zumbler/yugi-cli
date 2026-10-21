#!/usr/bin/env node
/**
 * End-to-end smoke test for `yugi-cli mcp`: spawns the built CLI as a real
 * stdio MCP server, lists its tools, and calls each read tool against
 * whatever catalog/index are present in `YUGI_CLI_HOME`. Not part of the
 * automated test suite (no model loading or real catalog data in `pnpm
 * test`); run manually after `pnpm build`, against a synced and indexed
 * `YUGI_CLI_HOME`, to verify the MCP server end to end. See the "Use with AI
 * agents (MCP)" section of the README.
 */
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const mainPath = path.join(here, '..', 'dist', 'main.js');

/** `StdioClientTransport`'s `env` must be `Record<string, string>`; drop undefined values. */
function stringEnv(env) {
  const out = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

const skipIndex =
  process.argv.includes('--no-index') ||
  process.env.YUGI_SMOKE_NO_INDEX === '1';

let hadError = false;

function reportCall(name, result) {
  if (result.isError) {
    hadError = true;
    console.error(`[${name}] isError:`, result.content?.[0]?.text);
    return;
  }
  console.log(`[${name}] ok`);
}

async function main() {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [mainPath, 'mcp'],
    env: stringEnv({
      ...process.env,
      YUGI_CLI_HOME: process.env.YUGI_CLI_HOME,
    }),
  });
  const client = new Client({ name: 'yugi-cli-smoke', version: '0.0.0' });
  await client.connect(transport);

  const { tools } = await client.listTools();
  console.log(
    'tools:',
    tools.map((tool) => tool.name),
  );

  const status = await client.callTool({
    name: 'catalog_status',
    arguments: {},
  });
  reportCall('catalog_status', status);
  if (!status.isError) {
    console.log('  ', JSON.stringify(status.structuredContent));
  }

  const search = await client.callTool({
    name: 'search_cards',
    arguments: {
      text: '"ritual monster" "to your hand"',
      type: ['Spell Card'],
      limit: 3,
    },
  });
  reportCall('search_cards', search);
  if (!search.isError) {
    for (const card of search.structuredContent.cards) {
      console.log(`   ${card.id}  ${card.name}`);
    }
  }

  const card = await client.callTool({
    name: 'get_card',
    arguments: { id: 4731783 },
  });
  reportCall('get_card', card);
  if (!card.isError) {
    console.log(
      `   ${card.structuredContent.id}  ${card.structuredContent.name}`,
    );
  }

  const interactions = await client.callTool({
    name: 'card_interactions',
    arguments: { name: 'Diabellstar the Black Witch', limit: 3 },
  });
  reportCall('card_interactions', interactions);
  if (!interactions.isError) {
    for (const group of interactions.structuredContent.groups) {
      console.log(
        `   ${group.group} ${group.total} truncated=${group.truncated}`,
      );
      const top = group.hits[0];
      if (top) {
        console.log(`     ${top.card.name}: ${top.evidence.sentence}`);
      }
    }
  }

  const onprogress = (progress) => {
    console.log('  [progress]', JSON.stringify(progress));
  };

  for (const attempt of ['first', 'second']) {
    const graph = await client.callTool(
      { name: 'catalog_graph', arguments: {} },
      undefined,
      { onprogress },
    );
    reportCall(`catalog_graph (${attempt})`, graph);
    if (!graph.isError) {
      console.log(
        `   built=${graph.structuredContent.built} edges=${graph.structuredContent.status.edgeCount} elapsedMs=${graph.structuredContent.elapsedMs}`,
      );
    }
  }

  const paths = await client.callTool({
    name: 'card_paths',
    arguments: {
      fromName: 'Diabellstar the Black Witch',
      toName: 'Cyberse Contract Witch',
      limit: 3,
    },
  });
  reportCall('card_paths', paths);
  if (!paths.isError) {
    const { paths: found, explored, truncated } = paths.structuredContent;
    console.log(
      `   paths=${found.length} explored=${explored} truncated=${truncated}`,
    );
    for (const step of found[0]?.steps ?? []) {
      console.log(
        `     ${step.from.name} -> ${step.to.name} (${step.kind}, ${step.confidence})`,
      );
    }
  }

  const viaPaths = await client.callTool({
    name: 'card_paths',
    arguments: {
      fromName: 'Diabellstar the Black Witch',
      toName: 'Cyberse Contract Witch',
      via: [{ name: 'Dark Magical Curtain' }],
      maxSteps: 5,
      limit: 3,
    },
  });
  reportCall('card_paths (via)', viaPaths);
  if (!viaPaths.isError) {
    const { paths: found, truncated } = viaPaths.structuredContent;
    console.log(`   paths=${found.length} truncated=${truncated}`);
    for (const step of found[0]?.steps ?? []) {
      console.log(
        `     ${step.from.name} -> ${step.to.name} (${step.kind}, ${step.confidence})`,
      );
    }
  }

  const missing = await client.callTool({
    name: 'card_paths',
    arguments: { fromName: 'Nope', toName: 'Cyberse Contract Witch' },
  });
  if (missing.isError) {
    console.log(
      `[card_paths error case] isError: ${missing.content?.[0]?.text}`,
    );
  } else {
    hadError = true;
    console.error('[card_paths error case] expected isError, got success');
  }

  if (skipIndex) {
    console.log('[ask_question] skipped (--no-index)');
  } else {
    const question = await client.callTool(
      {
        name: 'ask_question',
        arguments: {
          question: 'add 1 Ritual Monster from your Deck to your hand',
          limit: 3,
        },
      },
      undefined,
      { onprogress },
    );
    reportCall('ask_question', question);
    if (!question.isError) {
      for (const entry of question.structuredContent.cards) {
        console.log(
          `   ${entry.card.id}  ${entry.card.name}  (score ${entry.score})`,
        );
      }
    }
  }

  await client.close();

  if (hadError) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
