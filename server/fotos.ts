import express, { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { put } from '@vercel/blob';
import { pool } from './db';

/**
 * Upload das fotos de produto para o Vercel Blob.
 *
 * Segue o mesmo contrato do b2b integrador (uIntegraBlob.pas / SincronizarFotos),
 * para que as fotos enviadas pelo painel e pelo ERP sejam indistinguíveis:
 *  - caminho determinístico  produtos/<empresa_id>/<id com 9 dígitos>-<slot>.jpg
 *  - acesso público, sem sufixo aleatório, sobrescrevendo o objeto existente
 *  - cache de 1 ano no CDN, furado pelo sufixo ?v=<8 primeiros caracteres de um MD5>
 *  - sempre JPEG que cabe em 400×400 (o redimensionamento é feito no navegador)
 *
 * A rota só devolve a URL: quem grava produtos.fotoN_url é o formulário, ao salvar.
 * O hash_fotos não é alterado de propósito — ele reflete as fotos do ERP, e mudá-lo
 * faria o integrador reprocessar o produto e sobrescrever a foto enviada aqui.
 */

const PASTA = 'produtos';
const CACHE_MAX_AGE = 31536000; // 1 ano, igual ao padrão do integrador
const TAMANHO_MAXIMO = 5 * 1024 * 1024;

/** Assinatura de arquivo JPEG: FF D8 FF */
function ehJpeg(buf: Buffer): boolean {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

export function caminhoFotoProduto(empresaId: number, produtoId: number, slot: number): string {
  // 9 dígitos com zeros à esquerda; id maior só fica mais longo, nunca truncado
  return `${PASTA}/${empresaId}/${String(produtoId).padStart(9, '0')}-${slot}.jpg`;
}

export function createFotosRouter() {
  const router = Router();

  router.post(
    '/admin/produtos/:id/fotos/:slot',
    express.raw({ type: () => true, limit: TAMANHO_MAXIMO }),
    async (req: Request, res: Response) => {
      try {
        const empresaId = Number(req.header('x-empresa-id'));
        const produtoId = Number(req.params.id);
        const slot = Number(req.params.slot);

        if (!Number.isInteger(empresaId) || empresaId <= 0) {
          return res.status(400).json({ error: 'Empresa não identificada na sessão.' });
        }
        if (!Number.isInteger(produtoId) || produtoId <= 0) {
          return res.status(400).json({ error: 'Salve o produto antes de enviar fotos.' });
        }
        if (!Number.isInteger(slot) || slot < 1 || slot > 4) {
          return res.status(400).json({ error: 'A foto deve ser do slot 1 a 4.' });
        }

        const token = process.env.BLOB_READ_WRITE_TOKEN;
        if (!token) {
          return res.status(500).json({
            error: 'Upload indisponível: BLOB_READ_WRITE_TOKEN não está configurado no servidor.',
          });
        }

        const conteudo = req.body as Buffer;
        if (!Buffer.isBuffer(conteudo) || conteudo.length === 0) {
          return res.status(400).json({ error: 'Nenhum arquivo foi recebido.' });
        }
        if (!ehJpeg(conteudo)) {
          return res.status(415).json({ error: 'A imagem precisa chegar em JPEG.' });
        }

        // O produto precisa ser da empresa da sessão
        const [rows] = await pool.query<any[]>(
          'SELECT id FROM produtos WHERE id = ? AND empresa_id = ? LIMIT 1',
          [produtoId, empresaId],
        );
        if (!rows.length) {
          return res.status(404).json({ error: 'Produto não encontrado nesta empresa.' });
        }

        const blob = await put(caminhoFotoProduto(empresaId, produtoId, slot), conteudo, {
          access: 'public',
          contentType: 'image/jpeg',
          addRandomSuffix: false,
          allowOverwrite: true,
          cacheControlMaxAge: CACHE_MAX_AGE,
          token,
        });

        const versao = crypto.createHash('md5').update(conteudo).digest('hex').slice(0, 8);
        res.json({ url: `${blob.url}?v=${versao}`, pathname: blob.pathname, bytes: conteudo.length });
      } catch (err: any) {
        const muitoGrande = err?.type === 'entity.too.large';
        res.status(muitoGrande ? 413 : 500).json({
          error: muitoGrande
            ? 'A imagem passou de 5 MB.'
            : `Falha ao enviar a foto para o Vercel Blob: ${err?.message || err}`,
        });
      }
    },
  );

  return router;
}
