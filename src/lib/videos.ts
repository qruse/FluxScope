import type { Lang } from '../i18n/ui';

// The channel's long videos only, newest first, updated by hand from its Videos tab (user, 12/1: Shorts are not shown).
// Each one has its YouTube thumbnail at public/images/youtube/long-<id>.webp (640x360). `post` is the slug of the
// column a video was made from: the home shows a "watch" button on that column's card.
export const homeVideos = [
  { id: '3IXASFfpDaI', tag: 'heist', ko: '경찰 Peppo와 도둑 Pickle의 대결: AI 학습 게임', en: 'Cop Peppo vs Thief Pickle: An AI Learning Game', altKo: '썸네일: 도둑 vs 경찰, AI 게임', altEn: 'Thumbnail: thief vs cop, an AI game' },
  { id: '_UmYe53MrPc', tag: 'column', post: 'google-gemini-world-model', ko: '클로드, GPT보다 제미나이가 가장 먼저 초지능 달성? 월드모델 전략에 대해 알아보자', en: "Gemini Before Claude and GPT to ASI? Google's World Model Strategy", altKo: '썸네일: Gemini가 이제 ChatGPT, Claude를 이긴다?', altEn: 'Thumbnail: will Gemini now beat ChatGPT and Claude?' },
  { id: 'VTKwW0rsIKs', tag: 'column', post: 'claude-ai-research-sabotage', ko: 'Anthropic, AI 사보타주 논란? 클로드가 다른 AI를 학습하는걸 방해한다고?', en: "Anthropic AI Sabotage Row? Is Claude Blocking Other AIs' Training?", altKo: '썸네일: 클로드가 다른 AI의 학습을 공격한다!? 사보타주 논란 정리', altEn: 'Thumbnail: is Claude attacking other AIs’ training? The sabotage row explained' },
  { id: 'aPgmmxWk7y4', tag: 'column', post: 'musk-tesla-spacex-big-picture', ko: 'SpaceX의 우주 데이터센터의 진짜 목적은?', en: "What is SpaceX's space data center really for?", altKo: '썸네일: 일론 머스크가 우주에 데이터센터를 만드는 진짜 이유', altEn: 'Thumbnail: the real reason Elon Musk is building data centers in space' },
  { id: 'bYC6t7F4TiI', tag: 'column', post: 'us-ai-labs-closed-frontier-strategy', ko: '중국과 미국 AI 격차 심화: Anthropic과 OpenAI의 전략을 알아보자', en: "The widening US–China AI gap: Anthropic's and OpenAI's strategies", altKo: '썸네일: 앞으로 중국 AI가 크게 밀릴 거라고? 19점 차', altEn: 'Thumbnail: will Chinese AI fall far behind? A 19-point gap' },
  { id: 'A5k7VSaIRkU', tag: 'parking', ko: 'AI로 주차 연습하기', en: 'Practicing parking with AI' },
  { id: '6C8G6IZaYzM', tag: 'island', ko: 'AI가 무인도에서 살아남을 수 있을까? 2', en: 'Can an AI survive on a desert island? 2' },
  { id: 'RBsO2v9PNL4', tag: 'island', ko: 'AI가 무인도에서 살아남을 수 있을까?', en: 'Can an AI survive on a desert island?' },
] as const;

const tags = { column: ['칼럼', 'Column'], parking: ['주차', 'Parking'], island: ['무인도', 'Island'], heist: ['경찰과 도둑', 'Cop & thief'] } as const;
export const videoTag = (tag: keyof typeof tags, lang: Lang) => tags[tag][lang === 'ko' ? 0 : 1];
export const videoUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
