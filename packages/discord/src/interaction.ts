import {
  ChatInputCommandInteraction,
  Interaction,
  InteractionReplyOptions,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { captureException } from "@auxbot/sentry";

export interface AuxInteraction {
  data: SlashCommandBuilder;
  execute: (interaction: ChatInputCommandInteraction) => Promise<void>;
}

const interactions: AuxInteraction[] = [];
export function registerInteraction(interaction: AuxInteraction) {
  interactions.push(interaction);
}

export function getInteractions(): AuxInteraction[] {
  return interactions;
}

export function getInteraction(name: string): AuxInteraction | undefined {
  return interactions.find((interaction) => interaction.data.name === name);
}

async function replyWithError(interaction: ChatInputCommandInteraction): Promise<void> {
  const payload: InteractionReplyOptions = {
    content: "Something went wrong while running this command.",
    flags: MessageFlags.Ephemeral,
  };

  try {
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(payload);
    } else {
      await interaction.reply(payload);
    }
  } catch (replyError) {
    captureException(replyError, {
      tags: { function: "replyWithError", command: interaction.commandName },
    });
  }
}

export async function executeCommandHandler(interaction: Interaction): Promise<void> {
  if (!interaction.isChatInputCommand()) {
    console.log("Received a non-chat input command interaction, ignoring");
    return;
  }

  const command = getInteraction(interaction.commandName);
  if (!command) {
    captureException(new Error(`Command not found: ${interaction.commandName}`), {
      tags: { function: "executeCommandHandler", command: interaction.commandName },
    });
    await replyWithError(interaction);
    return;
  }

  try {
    await command.execute(interaction);
  } catch (error) {
    captureException(error, {
      tags: { function: "executeCommandHandler", command: interaction.commandName },
    });
    await replyWithError(interaction);
  }
}
