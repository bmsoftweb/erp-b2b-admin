// Função serverless da Vercel: o mesmo app Express do servidor local.
import { criarApp } from '../server';

const app = criarApp();

export default async function handler(req: any, res: any) {
  (await app)(req, res);
}
