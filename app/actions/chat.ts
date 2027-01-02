'use server'

import type { ChatHistoryMessage } from '../../lib/chatHistory';
import type { LiveCanvasContext } from '../../lib/canvasCoBuild';
import { DEFAULT_GENERATION_OPTIONS, type GenerateDesignOptions } from '../../lib/designGeneration';

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

type ChatProvider = 'openai' | 'qwen' | 'gemini';

// Streaming server action for the selected chat provider.
export async function askMistral(
  prompt: string,
  provider: ChatProvider = 'qwen',
  accessToken?: string,
  history: ChatHistoryMessage[] = [],
  options?: {
    designId?: string;
    selectedNodeName?: string;
    liveCanvas?: LiveCanvasContext;
    coBuild?: boolean;
    contextScopeOverride?: 'current_canvas' | 'fresh_canvas';
  },
) {
  // Use an env var that changes based on where the app is running
  const LLM_SERVICE_URL = process.env.LLM_SERVICE_URL || 'http://localhost:3002';
  
  const body: Record<string, unknown> = { prompt, provider, history };
  if (options?.designId) body.designId = options.designId;
  if (options?.selectedNodeName) body.selectedNodeName = options.selectedNodeName;
  if (options?.liveCanvas) body.liveCanvas = options.liveCanvas;
  if (options?.coBuild) body.coBuild = true;
  if (options?.contextScopeOverride) body.contextScopeOverride = options.contextScopeOverride;

  const res = await fetch(`${LLM_SERVICE_URL}/api/v1/llm/stream`, {
    method: 'POST',
    headers: { 
      'Accept': 'text/event-stream',
      'Content-Type': 'application/json',
      'X-Chat-Progress': '1',
      ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });

  if (!res.ok) {
    if (res.status === 429) {
      throw new Error('Anonymous chat limit reached. Please try again in a minute.');
    }
    console.error(`LLM Service Error: ${res.status} ${res.statusText}`);
    throw new Error('Failed to reach LLM Service');
  }

  return res.body;
}

export async function sendChatMessage(messages: Message[]) {
  try {
    const ollamaHost = process.env.OLLAMA_HOST || 'http://localhost:11434';
    
    const response = await fetch(`${ollamaHost}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'mistral-nemo:latest',
        messages: messages,
        stream: false,
      }),
    });

    if (!response.ok) {
      throw new Error(`API request failed: ${response.statusText}`);
    }

    const data = await response.json();
    return {
      success: true,
      content: data.message?.content || 'Sorry, I could not generate a response.',
    };
  } catch (error) {
    console.error('Error calling Ollama API:', error);
    return {
      success: false,
      content: 'Sorry, I encountered an error while processing your request. Please make sure the Ollama service is running.',
    };
  }
}

// Generate design using LLM agent
export async function generateDesign(
  query: string,
  accessToken?: string,
  options?: GenerateDesignOptions,
) {
  try {
    if (!accessToken) {
      return {
        success: false,
        error: 'Unauthorized: No access token provided.',
      };
    }

    const LLM_SERVICE_URL = process.env.LLM_SERVICE_URL || 'http://localhost:3002';
    const resolvedOptions: GenerateDesignOptions = {
      ...DEFAULT_GENERATION_OPTIONS,
      ...(options || {}),
    };
    
    const response = await fetch(`${LLM_SERVICE_URL}/api/v1/agent/generate-design`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ query, options: resolvedOptions }),
      cache: 'no-store',
    });

    if (!response.ok) {
      if (response.status === 401) {
        return { success: false, error: 'Unauthorized: Invalid or expired authentication token' };
      }
      
      throw new Error('Failed to generate design. Please try again.');
    }

    const data = await response.json();
    return {
      success: true,
      data: {
        designId: data.designId,
        name: data.name,
        message: data.message,
        status: data.status,
        reasoning: data.reasoning || [],
        metadata: data.metadata || {},
        validationDetails: data.validationDetails || null,
      },
    };
  } catch {
    return {
      success: false,
      error: 'Failed to generate design. Please try again.',
    };
  }
}

// RAG Chat using LLM service
export async function ragChat(prompt: string, accessToken?: string) {
  try {
    const LLM_SERVICE_URL = process.env.LLM_SERVICE_URL || 'http://localhost:3002';
    
    // Encode the prompt as a query parameter
    const params = new URLSearchParams({ prompt });
    const urlWithParams = `${LLM_SERVICE_URL}/api/v1/llm/v2/rag?${params.toString()}`;

    const response = await fetch(urlWithParams, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}),
      },
      cache: 'no-store',
    });

    if (!response.ok) {
      if (response.status === 429) {
        throw new Error('Anonymous chat limit reached. Please try again in a minute.');
      }
      const errorText = await response.text();
      console.error(`RAG Chat Error: ${response.status} ${response.statusText}`, errorText);
      throw new Error(`Failed to get RAG response: ${response.statusText}`);
    }

    // Check content type to handle both JSON and text responses
    const contentType = response.headers.get('content-type');
    let content = '';
    let metadata = {};

    if (contentType?.includes('application/json')) {
      // Response is JSON
      const data = await response.json();
      content = data.response || data.content || data.answer || 'No response received';
      metadata = data.metadata || {};
    } else {
      // Response is plain text
      content = await response.text();
    }

    return {
      success: true,
      data: {
        content,
        metadata,
      },
    };
  } catch (error) {
    console.error('Error calling RAG Chat:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to get RAG response',
    };
  }
}
