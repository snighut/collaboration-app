
import { Achievement } from './types';

// Descending order: 2026 down to 2014
export const YEARS = Array.from({ length: 13 }, (_, i) => 2026 - i);

const LOGOS = {
  microsoft: '/microsoft-logo.svg',
  syracuse: '/syracuse-logo.png',
  novartis: '/novartis-logo.png',
  shutterfly: '/shutterfly-logo.png'
};

export const INITIAL_ACHIEVEMENTS: Achievement[] = [
  {
    id: '2026-microsoft',
    year: 2026,
    title: 'AI Systems, Evals & Engineering at Scale',
    organization: 'Microsoft',
    role: 'Senior Software Engineer',
    description: 'Building and validating AI-powered workflows at consumer scale. Focused on strengthening test infrastructure and automated bug-finding pipelines with Playwright and MCP harnesses, running A/B flights, simulations, and structured evals, and making pragmatic architectural calls on when deterministic systems outperform SLMs and LLMs.',
    highlights: ['AI Evals & Flights', 'Playwright + MCP', 'Deterministic vs. SLM/LLM'],
    category: 'Professional',
    logoUrl: LOGOS.microsoft
  },
  {
    id: '2026',
    year: 2026,
    title: 'Nighutlabs & Production Kubernetes Homelab',
    organization: 'Personal Lab',
    role: 'Creator & Architect',
    description: 'Architected an immutable Talos Kubernetes homelab managed via Flux GitOps and OpenTofu to host 24/7 AI services and microservices. Built Nighutlabs—an AI-assisted System Design Canvas backed by NestJS, PostgreSQL, Qdrant RAG, and automated evaluation suites.',
    highlights: ['Talos Kubernetes', 'Flux GitOps', 'RAG & Evals'],
    category: 'Innovation'
  },
  {
    id: '2025',
    year: 2025,
    title: 'Consumer Platform Reliability & Observability',
    organization: 'Shutterfly',
    role: 'Senior Software Engineer',
    description: 'Hardened mission-critical consumer services with Splunk telemetry and proactive alerting, sustaining a 99.9% uptime SLA for millions of users across peak holiday traffic.',
    highlights: ['99.9% SLA', 'Splunk Observability', 'Peak Holiday Scale'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2024',
    year: 2024,
    title: 'Oracle-to-S3 Storage Architecture Migration',
    organization: 'Shutterfly',
    role: 'Senior Software Engineer',
    description: 'Led a zero-downtime hot-to-cold storage migration moving legacy Oracle workloads onto tiered AWS S3 lifecycles, reducing recurring infrastructure spend by $3M+ annually.',
    highlights: ['$3M+/yr Saved', 'Zero-Downtime Migration', 'AWS S3 Lifecycles'],
    category: 'Innovation',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2023',
    year: 2023,
    title: 'Project Service & MyProjects Ownership',
    organization: 'Shutterfly',
    role: 'Senior Software Engineer',
    description: 'Owned the core Project Service storing millions of customer creative projects alongside the MyProjects frontend. Resolved long-standing data consistency bottlenecks and introduced real-time service health dashboards.',
    highlights: ['Core Data Backbone', 'Consistency & Self-Healing'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2022',
    year: 2022,
    title: 'Build Pipeline & Developer Velocity Automation',
    organization: 'Shutterfly',
    role: 'Software Engineer',
    description: 'Automated internal product build and release workflows, cutting end-to-end product creation time by 80% and accelerating cross-team delivery cycles 5x.',
    highlights: ['80% Faster Builds', 'CI/CD Automation'],
    category: 'Innovation',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2021',
    year: 2021,
    title: 'Compliance Tooling & Release Automation',
    organization: 'Shutterfly',
    role: 'Software Engineer',
    description: 'Eliminated hundreds of manual engineering hours by building automated CCPA compliance utilities and release-candidate tooling, while beginning deeper applied work in ML workflows.',
    highlights: ['CCPA Automation', 'Release Engineering'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2020',
    year: 2020,
    title: 'Low-Latency Distributed Services & Canary Rollouts',
    organization: 'Shutterfly',
    role: 'Software Engineer',
    description: 'Engineered high-concurrency REST services targeting sub-second latency, backed by automated load testing and progressive canary deployments to safeguard production stability.',
    highlights: ['Sub-Second Latency', 'Canary Deployments'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2019',
    year: 2019,
    title: 'Consumer Engineering at 5M+ Active Users',
    organization: 'Shutterfly',
    role: 'Software Engineer',
    description: 'Transitioned from Enterprise to Consumer Engineering, shipping high-traffic customer workflows serving 5M+ active users while keeping production error rates tightly bounded.',
    highlights: ['5M+ Active Users', 'Consumer Scale'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2018',
    year: 2018,
    title: 'Event-Driven Print Ordering with Kafka',
    organization: 'Shutterfly',
    role: 'Software Engineer',
    description: 'Designed Kafka-based asynchronous processing pipelines for high-throughput print ordering, handling retry semantics, backpressure, and failure edge cases cleanly in production.',
    highlights: ['Apache Kafka', 'Async Pipelines'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2017',
    year: 2017,
    title: 'Resilient Microservice Patterns',
    organization: 'Shutterfly',
    role: 'Software Engineer',
    description: 'Implemented circuit breakers, graceful degradation, and automated recovery patterns across distributed backend services to isolate downstream faults.',
    highlights: ['Fault Isolation', 'Microservices'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2016',
    year: 2016,
    title: 'Enterprise Onboarding Platforms',
    organization: 'Shutterfly Enterprise',
    role: 'Software Engineer',
    description: 'Joined the Shutterfly Enterprise team to build custom onboarding platforms for global brand partners from the ground up.',
    highlights: ['Full-Stack Delivery', 'Enterprise Platforms'],
    category: 'Professional',
    logoUrl: LOGOS.shutterfly
  },
  {
    id: '2015',
    year: 2015,
    title: 'R&D Full-Stack Engineering Internship',
    organization: 'Novartis',
    role: 'Software Engineering Intern',
    description: 'Built an internal full-stack R&D application using C#, ASP.NET, and AngularJS in the NYC Metro area.',
    highlights: ['C# / ASP.NET', 'AngularJS'],
    category: 'Internship',
    logoUrl: LOGOS.novartis
  },
  {
    id: '2014',
    year: 2014,
    title: 'M.S. in Computer Science',
    organization: 'Syracuse University',
    role: 'Graduate Student',
    description: 'Completed graduate studies in Computer Science with a focus on algorithms, distributed systems, and software engineering fundamentals.',
    highlights: ['M.S. Computer Science', 'Algorithms & Systems'],
    category: 'Academic',
    logoUrl: LOGOS.syracuse
  }
];

export const COLORS = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEEAD', '#D4A5A5', '#9B59B6', '#34495E'];

export const SVG_ASSETS = [
  { name: 'Star', path: 'M12 .587l3.668 7.568 8.332 1.151-6.064 5.828 1.48 8.279-7.416-3.967-7.417 3.967 1.481-8.279-6.064-5.828 8.332-1.151z' },
  { name: 'Circle', path: 'M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2z' },
  { name: 'Heart', path: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z' },
  { name: 'Lightning', path: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z' }
];

// Architectural component icons with professional SVG paths
export const ARCHITECTURE_COMPONENTS = {
  'api-gateway': {
    label: 'API Gateway',
    color: '#FF6B6B',
    width: 100,
    height: 80,
    // Gateway/Door icon
    iconPath: 'M6 2 L18 2 C19 2 20 3 20 4 L20 20 C20 21 19 22 18 22 L6 22 C5 22 4 21 4 20 L4 4 C4 3 5 2 6 2 Z M10 8 L14 8 M10 12 L14 12 M10 16 L14 16 M9 2 L9 22 M15 2 L15 22'
  },
  'microservice': {
    label: 'Microservice',
    color: '#4ECDC4',
    width: 90,
    height: 90,
    // Hexagon with gear teeth
    iconPath: 'M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z M12 7 C14.5 7 16.5 9 16.5 11.5 C16.5 14 14.5 16 12 16 C9.5 16 7.5 14 7.5 11.5 C7.5 9 9.5 7 12 7 Z M12 9 C10.5 9 9.5 10 9.5 11.5 C9.5 13 10.5 14 12 14 C13.5 14 14.5 13 14.5 11.5 C14.5 10 13.5 9 12 9 Z'
  },
  'database': {
    label: 'Database',
    color: '#45B7D1',
    width: 80,
    height: 100,
    // Cylinder database
    iconPath: 'M4 6 C4 4 7.5 2 12 2 C16.5 2 20 4 20 6 M4 6 L4 18 C4 20 7.5 22 12 22 C16.5 22 20 20 20 18 L20 6 M4 6 C4 8 7.5 10 12 10 C16.5 10 20 8 20 6 M4 12 C4 14 7.5 16 12 16 C16.5 16 20 14 20 12'
  },
  'cache': {
    label: 'Cache',
    color: '#FFC107',
    width: 90,
    height: 70,
    // Lightning bolt in box
    iconPath: 'M3 6 L21 6 L21 18 L3 18 Z M13 8 L10 12 L12 12 L9 16 L14 11 L12 11 L15 8 Z'
  },
  'message-queue': {
    label: 'Message Queue',
    color: '#96CEB4',
    width: 100,
    height: 70,
    // Multiple connected boxes
    iconPath: 'M2 6 L8 6 L8 14 L2 14 Z M10 6 L16 6 L16 14 L10 14 Z M18 6 L24 6 L24 14 L18 14 Z M8 10 L10 10 M16 10 L18 10'
  },
  'load-balancer': {
    label: 'Load Balancer',
    color: '#9B59B6',
    width: 100,
    height: 80,
    // Distributor icon
    iconPath: 'M12 2 L12 6 M12 6 L4 10 M12 6 L20 10 M12 6 L12 10 M4 10 L4 14 M20 10 L20 14 M12 10 L12 14 M4 14 L8 14 M12 14 L12 18 M20 14 L16 14 M8 14 L8 18 M16 14 L16 18 M8 18 L8 22 M12 18 L12 22 M16 18 L16 22'
  },
  'storage': {
    label: 'Storage',
    color: '#D4A5A5',
    width: 90,
    height: 100,
    // Filing cabinet
    iconPath: 'M4 2 L20 2 L20 8 L4 8 Z M4 8 L20 8 L20 14 L4 14 Z M4 14 L20 14 L20 22 L4 22 Z M7 4 L9 4 M7 10 L9 10 M7 17 L9 17'
  },
  'cdn': {
    label: 'CDN',
    color: '#FF6B6B',
    width: 90,
    height: 90,
    // Globe with network lines
    iconPath: 'M12 2 C6.5 2 2 6.5 2 12 C2 17.5 6.5 22 12 22 C17.5 22 22 17.5 22 12 C22 6.5 17.5 2 12 2 Z M12 2 L12 22 M2 12 L22 12 M4 7 C6 8 8 8.5 12 8.5 C16 8.5 18 8 20 7 M4 17 C6 16 8 15.5 12 15.5 C16 15.5 18 16 20 17'
  },
  'lambda': {
    label: 'Lambda',
    color: '#FF9500',
    width: 80,
    height: 80,
    // Lambda symbol
    iconPath: 'M7 2 L10 2 L12 8 L14 2 L17 2 L19 12 L15 22 L12 22 L14 16 L12 12 L8 22 L5 22 Z'
  },
  'container': {
    label: 'Container',
    color: '#0066CC',
    width: 85,
    height: 85,
    // Box/container
    iconPath: 'M4 6 L12 2 L20 6 L20 18 L12 22 L4 18 Z M4 6 L12 10 L20 6 M12 10 L12 22 M4 12 L12 16 M20 12 L12 16'
  },
  'kubernetes': {
    label: 'Kubernetes',
    color: '#326CE5',
    width: 90,
    height: 90,
    // K8s wheel
    iconPath: 'M12 2 L15 7 L21 7 L17 11 L19 17 L12 13 L5 17 L7 11 L3 7 L9 7 Z M12 8 L12 13 M10 10 L14 10 M10 13 L14 13'
  },
  'cloud': {
    label: 'Cloud',
    color: '#4ECDC4',
    width: 110,
    height: 70,
    // Cloud shape
    iconPath: 'M18 10 C20 10 22 12 22 14 C22 16 20 18 18 18 L7 18 C5 18 3 16 3 14 C3 12 5 10 7 10 C7 7 9 5 12 5 C15 5 17 7 17 10 C17 10 17.5 10 18 10 Z'
  },
  'server': {
    label: 'Server',
    color: '#34495E',
    width: 85,
    height: 100,
    // Stacked server
    iconPath: 'M4 3 L20 3 L20 8 L4 8 Z M4 9 L20 9 L20 14 L4 14 Z M4 15 L20 15 L20 21 L4 21 Z M6 5 C6.5 5 7 5.5 7 6 C7 6.5 6.5 7 6 7 C5.5 7 5 6.5 5 6 C5 5.5 5.5 5 6 5 Z M6 11 C6.5 11 7 11.5 7 12 C7 12.5 6.5 13 6 13 C5.5 13 5 12.5 5 12 C5 11.5 5.5 11 6 11 Z M6 17 C6.5 17 7 17.5 7 18 C7 18.5 6.5 19 6 19 C5.5 19 5 18.5 5 18 C5 17.5 5.5 17 6 17 Z'
  },
  'user': {
    label: 'User',
    color: '#95A5A6',
    width: 70,
    height: 80,
    // Person icon
    iconPath: 'M12 2 C14.5 2 16.5 4 16.5 6.5 C16.5 9 14.5 11 12 11 C9.5 11 7.5 9 7.5 6.5 C7.5 4 9.5 2 12 2 Z M12 13 C7 13 3 15 3 18 L3 22 L21 22 L21 18 C21 15 17 13 12 13 Z'
  },
  'mobile-app': {
    label: 'Mobile',
    color: '#1ABC9C',
    width: 60,
    height: 100,
    // Mobile phone
    iconPath: 'M7 2 L17 2 C18 2 19 3 19 4 L19 20 C19 21 18 22 17 22 L7 22 C6 22 5 21 5 20 L5 4 C5 3 6 2 7 2 Z M10 19 L14 19 M12 3.5 C12.5 3.5 13 4 13 4.5 C13 5 12.5 5.5 12 5.5 C11.5 5.5 11 5 11 4.5 C11 4 11.5 3.5 12 3.5 Z'
  },
  'web-app': {
    label: 'Web App',
    color: '#3498DB',
    width: 100,
    height: 80,
    // Browser window
    iconPath: 'M2 4 L22 4 L22 20 L2 20 Z M2 8 L22 8 M4 6 C4.5 6 5 6.5 5 7 C5 7.5 4.5 8 4 8 C3.5 8 3 7.5 3 7 C3 6.5 3.5 6 4 6 Z M7 6 C7.5 6 8 6.5 8 7 C8 7.5 7.5 8 7 8 C6.5 8 6 7.5 6 7 C6 6.5 6.5 6 7 6 Z M10 6 C10.5 6 11 6.5 11 7 C11 7.5 10.5 8 10 8 C9.5 8 9 7.5 9 7 C9 6.5 9.5 6 10 6 Z M6 12 L10 16 L18 11'
  },
  'firewall': {
    label: 'Firewall',
    color: '#E74C3C',
    width: 85,
    height: 95,
    // Shield
    iconPath: 'M12 2 L20 6 L20 12 C20 17 16.5 21 12 22 C7.5 21 4 17 4 12 L4 6 Z M8 12 L11 15 L16 9'
  },
  'monitor': {
    label: 'Monitor',
    color: '#F39C12',
    width: 95,
    height: 80,
    // Chart/monitoring
    iconPath: 'M2 4 L22 4 L22 18 L2 18 Z M6 14 L6 10 M10 14 L10 8 M14 14 L14 11 M18 14 L18 9'
  },
  'text-box': {
    label: 'Text Box',
    color: '#7F8C8D',
    width: 100,
    height: 80,
    // Document with text lines
    iconPath: 'M6 2 L16 2 L20 6 L20 22 L6 22 Z M16 2 L16 6 L20 6 M8 10 L16 10 M8 13 L16 13 M8 16 L12 16'
  },
  // AI & LLM inference architecture components
  'llm': {
    label: 'LLM',
    color: '#8B5CF6',
    width: 95,
    height: 85,
    // Neural nodes + sparkle star
    iconPath: 'M12 2 L14 8 L20 10 L14 12 L12 18 L10 12 L4 10 L10 8 Z M18 15 L19 18 L22 19 L19 20 L18 23 L17 20 L14 19 L17 18 Z'
  },
  'slm': {
    label: 'SLM',
    color: '#A78BFA',
    width: 85,
    height: 80,
    // Compact AI microchip
    iconPath: 'M7 7 L17 7 L17 17 L7 17 Z M10 10 L14 10 L14 14 L10 14 Z M9 3 L9 7 M15 3 L15 7 M9 17 L9 21 M15 17 L15 21 M3 9 L7 9 M3 15 L7 15 M17 9 L21 9 M17 15 L21 15'
  },
  'vllm': {
    label: 'vLLM',
    color: '#EC4899',
    width: 95,
    height: 80,
    // Paged GPU tensor engine (V + parallel compute bars)
    iconPath: 'M3 5 L8 19 L13 5 M15 6 L21 6 M15 10 L21 10 M15 14 L21 14 M15 18 L21 18'
  },
  'llmd': {
    label: 'llm-d',
    color: '#F43F5E',
    width: 95,
    height: 80,
    // Distributed inference cluster router
    iconPath: 'M12 3 L12 8 M12 8 L5 13 M12 8 L19 13 M3 14 L8 14 L8 20 L3 20 Z M10 14 L14 14 L14 20 L10 20 Z M16 14 L21 14 L21 20 L16 20 Z M12 8 L12 14'
  },
  'kv-cache': {
    label: 'KV Cache',
    color: '#F59E0B',
    width: 95,
    height: 75,
    // Key-value paged memory blocks + bolt
    iconPath: 'M3 4 L11 4 L11 10 L3 10 Z M13 4 L21 4 L21 10 L13 10 Z M3 14 L11 14 L11 20 L3 20 Z M17 12 L14 16 L17 16 L15 21 L20 15 L17 15 Z'
  },
  'vector-db': {
    label: 'Vector DB',
    color: '#06B6D4',
    width: 90,
    height: 100,
    // Cylinder with vector diamond
    iconPath: 'M4 6 C4 4 7.5 2 12 2 C16.5 2 20 4 20 6 M4 6 L4 18 C4 20 7.5 22 12 22 C16.5 22 20 20 20 18 L20 6 M4 6 C4 8 7.5 10 12 10 C16.5 10 20 8 20 6 M12 12 L15 15 L12 18 L9 15 Z'
  },
  'agent-orchestrator': {
    label: 'Agent Orch.',
    color: '#10B981',
    width: 105,
    height: 85,
    // Hub-and-spoke agent loop
    iconPath: 'M12 9 C13.7 9 15 10.3 15 12 C15 13.7 13.7 15 12 15 C10.3 15 9 13.7 9 12 C9 10.3 10.3 9 12 9 Z M12 3 L12 9 M12 15 L12 21 M4 7 L9.5 10.5 M20 7 L14.5 10.5 M4 17 L9.5 13.5 M20 17 L14.5 13.5'
  },
  'guardrail': {
    label: 'Guardrail',
    color: '#EF4444',
    width: 95,
    height: 90,
    // Security policy shield with inspection bars
    iconPath: 'M12 2 L20 5 L20 12 C20 17 16.5 20.5 12 22 C7.5 20.5 4 17 4 12 L4 5 Z M8 9 L16 9 M8 13 L14 13 M8 17 L12 17'
  },
  'model-router': {
    label: 'Model Router',
    color: '#6366F1',
    width: 100,
    height: 80,
    // Multi-model routing switch
    iconPath: 'M3 12 L9 12 M9 12 L15 6 L21 6 M9 12 L21 12 M9 12 L15 18 L21 18 M18 4 L21 6 L18 8 M18 10 L21 12 L18 14 M18 16 L21 18 L18 20'
  },
  'embedding-model': {
    label: 'Embeddings',
    color: '#14B8A6',
    width: 95,
    height: 80,
    // Text-to-vector transform matrix
    iconPath: 'M3 5 L9 5 L9 19 L3 19 Z M5 9 L7 9 M5 12 L7 12 M5 15 L7 15 M9 12 L14 12 M12 10 L14 12 L12 14 M15 5 L21 5 L21 9 L15 9 Z M15 10 L21 10 L21 14 L15 14 Z M15 15 L21 15 L21 19 L15 19 Z'
  },
  // Security, access control & deployment infrastructure components
  'proxmox-host': {
    label: 'Proxmox VE',
    color: '#E57000',
    width: 105,
    height: 85,
    // Hypervisor dual-node chevron + rack frame
    iconPath: 'M3 4 L21 4 L21 20 L3 20 Z M7 8 L11 12 L7 16 M17 8 L13 12 L17 16'
  },
  'k8s-namespace': {
    label: 'Namespace',
    color: '#38BDF8',
    width: 100,
    height: 85,
    // Segmented security zone boundary box
    iconPath: 'M4 4 L10 4 M14 4 L20 4 M20 4 L20 10 M20 14 L20 20 M20 20 L14 20 M10 20 L4 20 M4 20 L4 14 M4 10 L4 4 M9 9 L15 9 L15 15 L9 15 Z'
  },
  'security-group': {
    label: 'Sec Group',
    color: '#F43F5E',
    width: 95,
    height: 90,
    // Firewall shield with lock keyhole
    iconPath: 'M12 2 L20 5 L20 12 C20 17 16.5 20.5 12 22 C7.5 20.5 4 17 4 12 L4 5 Z M12 9 C13.1 9 14 9.9 14 11 C14 12.1 13.1 13 12 13 C10.9 13 10 12.1 10 11 C10 9.9 10.9 9 12 9 Z M12 13 L12 16'
  },
  'identity-provider': {
    label: 'OIDC / IAM',
    color: '#0EA5E9',
    width: 95,
    height: 85,
    // Identity badge with verified check
    iconPath: 'M4 5 L20 5 L20 19 L4 19 Z M9 10 C10.1 10 11 10.9 11 12 C11 13.1 10.1 14 9 14 C7.9 14 7 13.1 7 12 C7 10.9 7.9 10 9 10 Z M14 10 L18 10 M14 14 L17 14'
  },
  'rbac-policy': {
    label: 'RBAC',
    color: '#A855F7',
    width: 95,
    height: 85,
    // Key & role matrix
    iconPath: 'M7 14 C9.2 14 11 12.2 11 10 C11 7.8 9.2 6 7 6 C4.8 6 3 7.8 3 10 C3 12.2 4.8 14 7 14 Z M11 10 L21 10 M17 10 L17 14 M20 10 L20 13'
  },
  'secrets-vault': {
    label: 'Secrets Vault',
    color: '#F59E0B',
    width: 100,
    height: 85,
    // Padlock vault
    iconPath: 'M5 11 L19 11 L19 21 L5 21 Z M8 11 L8 7 C8 4.8 9.8 3 12 3 C14.2 3 16 4.8 16 7 L16 11 M12 15 L12 17'
  },
  'cert-manager': {
    label: 'TLS / Certs',
    color: '#22C55E',
    width: 95,
    height: 85,
    // Certificate seal + ribbon
    iconPath: 'M12 3 C15.9 3 19 6.1 19 10 C19 13.9 15.9 17 12 17 C8.1 17 5 13.9 5 10 C5 6.1 8.1 3 12 3 Z M9 10 L11 12 L15 8 M9 16 L8 22 L12 20 L16 22 L15 16'
  },
  'ingress-controller': {
    label: 'Ingress',
    color: '#06B6D4',
    width: 95,
    height: 85,
    // Traffic gate funnel
    iconPath: 'M3 5 L21 5 M5 5 L10 12 L10 19 L14 19 L14 12 L19 5'
  },
  'storage-class': {
    label: 'PVC / Storage',
    color: '#EC4899',
    width: 100,
    height: 85,
    // Layered persistent disk volumes
    iconPath: 'M4 5 L20 5 L20 10 L4 10 Z M4 14 L20 14 L20 19 L4 19 Z M12 10 L12 14 M7 7.5 L8 7.5 M7 16.5 L8 16.5'
  },
  'service-mesh': {
    label: 'mTLS Mesh',
    color: '#10B981',
    width: 100,
    height: 85,
    // Interconnected encrypted mesh hexagon
    iconPath: 'M12 3 L20 7.5 L20 16.5 L12 21 L4 16.5 L4 7.5 Z M12 3 L12 21 M4 7.5 L20 16.5 M20 7.5 L4 16.5'
  }
};
