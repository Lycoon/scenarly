import {
    DeleteObjectCommand,
    DeleteObjectsCommand,
    GetObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "process";

// A bucket created under a jurisdiction (e.g. "eu") is only reachable through
// that jurisdiction's endpoint; the default one answers NoSuchBucket.
const S3_JURISDICTION = env.S3_JURISDICTION ? `${env.S3_JURISDICTION}.` : "";
export const S3_ENDPOINT = `https://${env.S3_ACCOUNT_ID}.${S3_JURISDICTION}r2.cloudflarestorage.com`;

const client = new S3Client({
    region: "auto",
    endpoint: S3_ENDPOINT,
    credentials: {
        accessKeyId: env.S3_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
    },
});

export interface SignedUrlOptions {
    /** `Content-Type` the response should carry (e.g. `application/pdf`). */
    contentType?: string;
    /** `Content-Disposition` the response should carry (e.g. `inline; filename="x.pdf"`). */
    contentDisposition?: string;
}

export const getSignedDownloadUrl = async (
    name: string,
    expiresIn = 900,
    options: SignedUrlOptions = {},
): Promise<string | null> => {
    const params = {
        Bucket: env.S3_BUCKET,
        Key: name,
        ResponseContentType: options.contentType,
        ResponseContentDisposition: options.contentDisposition,
    };

    try {
        const command = new GetObjectCommand(params);
        return await getSignedUrl(client, command, { expiresIn });
    } catch (e) {
        console.error("An error occurred while getting signed download URL from S3: ", e);
        return null;
    }
};

export const destroy = async (name: string): Promise<boolean> => {
    const params = {
        Bucket: env.S3_BUCKET,
        Key: name,
    };

    try {
        await client.send(new DeleteObjectCommand(params));
        return true;
    } catch (e) {
        console.error("An error occurred while destroying object from S3: ", e);
        return false;
    }
};

/** Read an object's raw bytes (null if missing). Used to proxy private assets
 *  through the same-origin API, avoiding R2 CORS configuration. */
export const getObjectBytes = async (key: string): Promise<Uint8Array | null> => {
    try {
        const res = await client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
        if (!res.Body) return null;
        return await res.Body.transformToByteArray();
    } catch (e) {
        console.error("An error occurred while reading object from S3: ", e);
        return null;
    }
};

/** Upload raw bytes under `key` (generic binary, e.g. board image/audio assets). */
export const putObject = async (
    key: string,
    body: Uint8Array | Buffer,
    contentType: string,
): Promise<boolean> => {
    const params = {
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
    };

    try {
        await client.send(new PutObjectCommand(params));
        return true;
    } catch (e) {
        console.error("An error occurred while uploading object to S3: ", e);
        return false;
    }
};

/**
 * Delete every object under a prefix (best-effort).
 *
 * Authoritative where `destroyMany` is not: it deletes what the bucket actually
 * holds rather than what the database remembers, so objects whose tracking row
 * was lost still get reclaimed.
 *
 * The prefix must end with "/" — a bare prefix would also match sibling keys
 * that merely start with the same characters, and an empty one would target
 * the whole bucket.
 */
export const destroyPrefix = async (prefix: string): Promise<boolean> => {
    if (!prefix.endsWith("/")) {
        console.error(`Refusing to destroy S3 prefix "${prefix}": must end with "/"`);
        return false;
    }

    try {
        let continuationToken: string | undefined;

        do {
            const listed = await client.send(
                new ListObjectsV2Command({
                    Bucket: env.S3_BUCKET,
                    Prefix: prefix,
                    ContinuationToken: continuationToken,
                }),
            );

            // ListObjectsV2 pages at 1000 keys, the same cap DeleteObjects takes.
            const keys = listed.Contents?.flatMap((o) => (o.Key ? [{ Key: o.Key }] : [])) ?? [];
            if (keys.length > 0) {
                const res = await client.send(
                    new DeleteObjectsCommand({
                        Bucket: env.S3_BUCKET,
                        Delete: { Objects: keys },
                    }),
                );
                if (res.Errors?.length) {
                    console.error("S3 DeleteObjects reported errors while destroying prefix: ", res.Errors);
                    return false;
                }
            }

            continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
        } while (continuationToken);

        return true;
    } catch (e) {
        console.error("An error occurred while destroying an S3 prefix: ", e);
        return false;
    }
};

/** S3 / R2 hard cap on keys per `DeleteObjects` request. */
export const S3_DELETE_BATCH_SIZE = 1000;

/**
 * Delete many objects in chunks of at most 1,000 keys (the S3/R2 limit) and
 * report both overall success and the exact keys confirmed deleted (excluding
 * any per-key errors or failed chunks).
 */
export const destroyManyDetailed = async (keys: string[]): Promise<{ deleted: string[]; ok: boolean }> => {
    const unique = Array.from(new Set(keys));
    if (unique.length === 0) return { deleted: [], ok: true };

    const deleted: string[] = [];
    let ok = true;

    for (let i = 0; i < unique.length; i += S3_DELETE_BATCH_SIZE) {
        const chunk = unique.slice(i, i + S3_DELETE_BATCH_SIZE);
        try {
            const res = await client.send(
                new DeleteObjectsCommand({
                    Bucket: env.S3_BUCKET,
                    Delete: { Objects: chunk.map((Key) => ({ Key })) },
                }),
            );
            const errors = res.Errors ?? [];
            if (errors.length > 0) {
                ok = false;
                console.error("S3 DeleteObjects reported errors: ", errors);
                // If an error lacks a key, we cannot safely attribute which keys succeeded.
                if (errors.some((err) => !err.Key)) continue;
                const failed = new Set(errors.map((err) => err.Key!));
                for (const key of chunk) {
                    if (!failed.has(key)) deleted.push(key);
                }
            } else {
                deleted.push(...chunk);
            }
        } catch (e) {
            ok = false;
            console.error("An error occurred while destroying objects from S3: ", e);
        }
    }

    return { deleted, ok };
};

/** Delete many objects at once (chunked to S3/R2 limits). Returns true only if every key succeeded. */
export const destroyMany = async (keys: string[]): Promise<boolean> => {
    const { ok } = await destroyManyDetailed(keys);
    return ok;
};
