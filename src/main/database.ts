import sqlite3 from "sqlite3";
import { join } from "path";
import { Book } from "../models/book";
import {
  FilterByRating,
  FilterByTag,
  FILTER_BY_RATING,
  FILTER_BY_TAG,
} from "../models/filter";
import { SortOrder, SORT_ORDER } from "../models/sortOrder";

let db: sqlite3.Database | null = null;

export type BookFileInfoWithId = {
  id: string;
  path: string;
  title: string;
  modifiedTime: string;
};

type Row = {
  id: string;
  path: string;
  title: string;
  author: string;
  thumbnailPath: string;
  modifiedTime: string;
  registeredTime: string;
  rating: number;
};

type FilterAndFetchResult = {
  filterResult: {
    count: number;
  };
  fetchResult: {
    books: Book[];
  };
};

type AddBooksFailedInfo = {
  book: BookFileInfoWithId;
  error: string;
};

type AddBooksResult = {
  succeeded: Book[];
  failed: AddBooksFailedInfo[];
};

// データベース初期化
function initialize(data_dir: string) {
  const databasePath: string = join(data_dir, "books.db");

  console.log(databasePath);

  db = new sqlite3.Database(databasePath);

  db?.serialize(() => {
    db?.run(
      `CREATE TABLE IF NOT EXISTS books(
        id TEXT UNIQUE,
        path TEXT UNIQUE,
        title TEXT,
        author TEXT DEFAULT '',
        thumbnailPath TEXT DEFAULT '',
        modifiedTime TEXT DEFAULT '',
        registeredTime TEXT DEFAULT '',
        rating INTEGER DEFAULT 0
      )`
    );
    /*
    // カラムを追加する。すでにカラムが存在する場合はエラーになるためコールバックを渡しておく。
    db?.run(
      "ALTER TABLE books ADD COLUMN rating INTEGER DEFAULT 0",
      (err: Error | null) => {
        if (err) console.error(err);
      }
    );
    */
  });
}

// データベース終了
function finalize() {
  db?.close();
}

// LIKE の特殊文字 (\ % _) をエスケープする
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function findBooks(searchQuery: string): Promise<Book[]> {
  return new Promise((resolve, reject) => {
    const pattern = `%${escapeLikePattern(searchQuery)}%`;
    db?.all(
      "SELECT * FROM books WHERE title LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\'",
      [pattern, pattern],
      (err: Error, rows: Row[]) => {
        if (err) reject(err);

        resolve(rows);
      }
    );
  });
}

function getBookCount(): Promise<number> {
  return new Promise((resolve, reject) => {
    db?.get(
      "SELECT COUNT(*) AS count FROM books",
      (err: Error | null, row: { count: number }) => {
        if (err) reject(err);

        resolve(row.count);
      }
    );
  });
}

function filterAndFetchBooks(
  filterKeyword: string,
  filterTag: FilterByTag,
  filterRating: FilterByRating,
  sortOrder: SortOrder,
  fetchCount: number,
  fetchOffset: number
): Promise<FilterAndFetchResult> {
  return new Promise((resolve, reject) => {
    const pattern = `%${escapeLikePattern(filterKeyword)}%`;
    const params: unknown[] = [pattern, pattern];
    let query =
      "FROM books WHERE (title LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\')";

    if (filterTag === FILTER_BY_TAG.TAGGED) {
      query += " AND (author <> '')";
    } else if (filterTag === FILTER_BY_TAG.UNTAGGED) {
      query += " AND (author == '')";
    }

    if (filterRating === FILTER_BY_RATING.EXCELLENT) {
      query += " AND (rating == 5)";
    } else if (filterRating === FILTER_BY_RATING.GOOD) {
      query += " AND (rating == 4)";
    } else if (filterRating === FILTER_BY_RATING.OK) {
      query += " AND (rating == 3)";
    } else if (filterRating === FILTER_BY_RATING.POOR) {
      query += " AND (rating == 2)";
    } else if (filterRating === FILTER_BY_RATING.VERY_BAD) {
      query += " AND (rating == 1)";
    } else if (filterRating === FILTER_BY_RATING.UNRATED) {
      query += " AND (rating == 0)";
    }

    if (sortOrder === SORT_ORDER.MODIFIED_DESC) {
      query += " ORDER BY modifiedTime desc";
    } else if (sortOrder === SORT_ORDER.MODIFIED_ASC) {
      query += " ORDER BY modifiedTime asc";
    } else if (sortOrder === SORT_ORDER.REGISTERED_DESC) {
      query += " ORDER BY registeredTime desc";
    } else if (sortOrder === SORT_ORDER.REGISTERED_ASC) {
      query += " ORDER BY registeredTime asc";
    }

    console.log(query);

    db?.serialize(() => {
      let filterResultCount = 0;
      db?.get(
        `SELECT COUNT(*) AS count ${query}`,
        params,
        (err: Error | null, row: { count: number }) => {
          if (err) reject(err);

          filterResultCount = row.count;
        }
      );

      //query += ` LIMIT ${fetchCount} OFFSET ${fetchOffset}`;

      db?.all(`SELECT * ${query}`, params, (err: Error, rows: Row[]) => {
        if (err) reject(err);

        // 指定されたオフセットが件数よりも大きいなら無視する
        // (先頭ページの結果を返すことになる)
        const offset = rows.length <= fetchOffset ? 0 : fetchOffset;
        const books = rows.slice(offset, offset + fetchCount);

        resolve({
          filterResult: { count: filterResultCount },
          fetchResult: { books },
        });
      });
    });
  });
}

function getBookByPath(path: string): Promise<Book> {
  return new Promise((resolve, reject) => {
    db?.get(
      "SELECT * FROM books WHERE path = ?",
      path,
      (err: Error | null, row: Row) => {
        if (err) reject(err);

        resolve(row);
      }
    );
  });
}

function updateBook(
  path: string,
  title: string,
  author: string
): Promise<Book> {
  return new Promise((resolve, reject) => {
    db?.serialize(() => {
      db?.run(
        "UPDATE books SET title = ?, author = ? WHERE path = ?",
        title,
        author,
        path
      );
      db?.get(
        "SELECT * FROM books WHERE path = ?",
        path,
        (err: Error | null, row: Row) => {
          if (err) reject(err);

          resolve(row);
        }
      );
    });
  });
}

function updateBookThumbnail(
  path: string,
  thumbnailPath: string
): Promise<Book> {
  return new Promise((resolve, reject) => {
    db?.serialize(() => {
      db?.run(
        "UPDATE books SET thumbnailPath = ? WHERE path = ?",
        thumbnailPath,
        path
      );
      db?.get(
        "SELECT * FROM books WHERE path = ?",
        path,
        (err: Error | null, row: Row) => {
          if (err) reject(err);

          resolve(row);
        }
      );
    });
  });
}

function updateBookRating(path: string, rating: number): Promise<Book> {
  return new Promise((resolve, reject) => {
    db?.serialize(() => {
      db?.run("UPDATE books SET rating = ? WHERE path = ?", rating, path);
      db?.get(
        "SELECT * FROM books WHERE path = ?",
        path,
        (err: Error | null, row: Row) => {
          if (err) reject(err);

          resolve(row);
        }
      );
    });
  });
}

function addBook(
  path: string,
  title: string,
  modifiedTime: string
): Promise<Book> {
  const registeredTime = new Date(Date.now()).toISOString();

  return new Promise((resolve, reject) => {
    db?.serialize(() => {
      db?.run(
        "INSERT OR FAIL INTO books (path, title, modifiedTime, registeredTime) VALUES(?, ?, ?, ?)",
        path,
        title,
        modifiedTime,
        registeredTime,
        (err: Error | null) => {
          if (err) reject(err);
        }
      );
      db?.get(
        "SELECT * FROM books WHERE path = ?",
        path,
        (err: Error | null, row: Row) => {
          if (err) reject(err);

          resolve(row);
        }
      );
    });
  });
}

function addBooks(bookInfos: BookFileInfoWithId[]): Promise<AddBooksResult> {
  return new Promise((resolve, reject) => {
    const registeredTime = new Date(Date.now()).toISOString();

    db?.serialize(() => {
      const failedEntries: AddBooksFailedInfo[] = [];

      const stmt = db?.prepare(
        "INSERT OR FAIL INTO books (id, path, title, modifiedTime, registeredTime) VALUES(?, ?, ?, ?, ?)",
        (err: Error | null) => {
          if (err) reject(err);
        }
      );

      for (const info of bookInfos) {
        stmt?.run(
          [info.id, info.path, info.title, info.modifiedTime, registeredTime],
          (err: Error | null) => {
            if (err) {
              failedEntries.push({ book: info, error: err.message });
            }
          }
        );
      }

      stmt?.finalize((err: Error | null) => {
        if (err) reject(err);
      });

      db?.all(
        "SELECT * FROM books WHERE registeredTime = ?",
        registeredTime,
        (err: Error | null, rows: Row[]) => {
          if (err) reject(err);

          resolve({ succeeded: rows, failed: failedEntries });
        }
      );
    });
  });
}

function removeBook(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    db?.run("DELETE FROM books WHERE path = ?", path, (err: Error | null) => {
      if (err) reject(err);

      resolve(path);
    });
  });
}

export default {
  initialize,
  finalize,
  findBooks,
  getBookCount,
  filterAndFetchBooks,
  getBookByPath,
  updateBook,
  updateBookThumbnail,
  updateBookRating,
  addBook,
  addBooks,
  removeBook,
};
