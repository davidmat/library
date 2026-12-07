# D1 Database

To interact with your D1 database from your Worker, you need to access it through the environment bindings provided to the Worker (`env`).

A D1 binding has the type `D1Database`, and supports a number of methods, as listed below.

Timeouts and cancellation

The D1 binding does not accept a per-query timeout or `AbortSignal`. For guidance on retrying writes, refer to Timeouts, aborts, and idempotent writes.

## Methods

### `prepare()`

Creates a prepared statement without executing it. D1 rejects SQL transaction control statements when you execute the statement, not when you call `prepare()`.

#### Parameters

-   `query`: `String` Required
    -   The SQL query you wish to execute on the database.

#### Return values

-   `D1PreparedStatement`: `Object`
    -   An object which only contains methods. Refer to Prepared statement methods.

#### Guidance

You can use the `bind` method to dynamically bind a value into the query statement, as shown below.

-   Example of a static statement without using `bind`:

-   Example of an ordered statement using `bind`:

Refer to the `bind` method documentation for more information.

### `batch()`

Sends multiple SQL statements in one call to D1, reducing network round trips. D1 runs the statements in order in one SQLite transaction ↗︎ and commits them together. If a statement fails or D1 cannot commit the transaction, none of the changes in the batch take effect.

D1 manages the transaction for you. Do not include SQL transaction control statements in a batch.

To send batch statements, provide `D1Database::batch` a list of prepared statements and get the results in the same order.

#### Parameters

-   `statements`: `Array`
    -   An array of `D1PreparedStatement`s.

#### Return values

-   `results`: `Array`
    -   An array of `D1Result` objects containing the results of the `D1Database::prepare` statements. Each object is in the array position corresponding to the array position of the initial `D1Database::prepare` statement within the `statements`.
    -   Refer to `D1Result` for more information about this object.

Example of return values

#### Guidance

-   You can construct batches reusing the same prepared statement:

#### Multi-write atomic `batch()`

Use `env.DB.batch([...])` when multiple dependent writes must commit or roll back together.

This example inserts an order, writes a ledger entry, and debits an account in one `batch()` call. It uses whole credits and assumes `orders.account_id` references `accounts(id)` and `accounts.balance` uses `INTEGER NOT NULL CHECK (balance >= 0)`. If the account does not exist or the debit would make its balance negative, a constraint fails and D1 rolls back the batch.

An `UPDATE` whose `WHERE` clause matches no rows still succeeds. It does not cause D1 to roll back the batch. To check a condition and update a row in one statement, refer to Conditional atomic updates.

### `exec()`

Executes one or more queries directly without prepared statements or parameter bindings.

#### Parameters

-   `query`: `String` Required
    -   The SQL query statement without parameter binding.

#### Return values

-   `D1ExecResult`: `Object`
    -   The `count` property contains the number of executed queries.
    -   The `duration` property contains the duration of operation in milliseconds.
        -   Refer to `D1ExecResult` for more information.

Example of return values

#### Guidance

-   If an error occurs, an exception is thrown with the query and error messages, execution stops and further statements are not executed. Refer to Errors to learn more.
-   This method can have poorer performance (prepared statements can be reused in some cases) and, more importantly, is less safe.
-   Only use this method for maintenance and one-shot tasks (for example, migration jobs).
-   The input can be one or multiple queries separated by `\n`.
-   Do not include SQL transaction control statements. D1 rejects them when you call `exec()`.

### `dump`

Caution

This API only works on databases created during D1's alpha period. Check which version your database uses with `wrangler d1 info <DATABASE_NAME>`.

Dumps the entire D1 database to an SQLite compatible file inside an ArrayBuffer.

#### Parameters

-   None.

#### Return values

-   None.

### `withSession()`

Starts a D1 session which maintains sequential consistency among queries executed on the returned `D1DatabaseSession` object.

#### Parameters

-   `first-primary`: `String`Optional

    -   Directs the first query in the Session (whether read or write) to the primary database instance. Use this option if you need to start the Session with the most up-to-date data from the primary database instance.
    -   Subsequent queries in the Session may use read replicas.
    -   Subsequent queries in the Session have sequential consistency.
-   `first-unconstrained`: `String`Optional

    -   Directs the first query in the Session (whether read or write) to any database instance. Use this option if you do not need to start the Session with the most up-to-date data, and wish to prioritize minimizing query latency from the very start of the Session.
    -   Subsequent queries in the Session have sequential consistency.
    -   This is the default behavior when no parameter is provided.
-   `bookmark`: `String`Optional

    -   A `bookmark` from a previous D1 Session. This allows you to start a new Session from at least the provided `bookmark`.
    -   Subsequent queries in the Session have sequential consistency.

#### Return values

-   `D1DatabaseSession`: `Object`
    -   An object which contains the methods `prepare()` and `batch()` similar to `D1Database`, along with the additional `getBookmark` method.

#### Guidance

-   To use read replication, you have to use the D1 Sessions API, otherwise all queries will continue to be executed only by the primary database.
-   You can return the last encountered `bookmark` for a given Session using `session.getBookmark()`.

## `D1DatabaseSession` methods

### `getBookmark`

Retrieves the latest `bookmark` from the D1 Session.

#### Parameters

-   None

#### Return values

-   `bookmark`: `String | null`
    -   A `bookmark` which identifies the latest version of the database seen by the last query executed within the Session.
    -   Returns `null` if no query is executed within a Session.

### `prepare()`

This method is equivalent to `D1Database::prepare`.

### `batch()`

This method is equivalent to `D1Database::batch`.

Was this helpful?
