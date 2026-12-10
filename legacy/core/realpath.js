/**
 * @file src/core/realpath.js
 * @module core/realpath
 * @purpose Resolve a path into its real name on any volume: the disk of the system, a RAM disk,
 *          a network share.
 *
 *   Node.js has two realpaths, and they are not the same. The native one
 *   (`fs/promises.realpath`) asks the driver of the volume for the identity of the file, and it
 *   is fast — but a driver that does not know the files of the volume the way NTFS knows them
 *   (a RAM disk, some network mounts, some virtual drives) has no answer to give and says
 *   `EISDIR` about a file that is plainly there. The second one (`fs.realpath`) is written in
 *   JavaScript: it walks the path and reads the links by itself, and it works everywhere.
 *
 *   So the native one is asked first, and the walk of Node.js answers when the volume cannot.
 *   A path that is not there is still a path that is not there: the error of the volume is
 *   passed on as it is.
 *
 * @depends node:fs, node:fs/promises
 * @usedBy agent/paths
 * @exports resolveRealPath
 * @ai.tags filesystem, paths, portability
 * @ai.hint io
 * @changed 2026-12-10 The RAM disk broke the native realpath; the walk of Node.js is the fallback.
 */
import { realpath as legacyRealpath } from 'node:fs';
import { realpath as nativeRealpath } from 'node:fs/promises';

/**
 * The walk of Node.js: it reads the path by itself, link by link.
 * The callback form is used on purpose: it is the one that carries the JavaScript walk.
 * @param {string} target
 * @returns {Promise<string>}
 */
function walkRealpath(target) {
    return new Promise((resolve, reject) => {
        legacyRealpath(target, (error, resolved) => (error ? reject(error) : resolve(resolved)));
    });
}

/**
 * Resolve a path into its real name.
 * @param {string} target
 * @param {{ native?: (path: string) => Promise<string>,
 *           walk?: (path: string) => Promise<string> }} [options]
 * @returns {Promise<string>}
 */
export async function resolveRealPath(target, { native = nativeRealpath, walk = walkRealpath } = {}) {
    const wanted = String(target ?? '');
    try {
        return await native(wanted);
    } catch (error) {
        // The path is not there: there is nothing to walk, and the walk would say the same.
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') throw error;
        try {
            return await walk(wanted);
        } catch (walkError) {
            // A path that is not there is a path that is not there on every volume: the answer
            // of the walk is the truthful one.
            if (walkError?.code === 'ENOENT' || walkError?.code === 'ENOTDIR') throw walkError;
            // Any other failure is the failure of the volume, and the volume is the one to
            // name: its error is the one that says why.
            throw error;
        }
    }
}
