// Monitor types and their settings, mirrored from the conditions in pages/EditMonitor.vue

export const TYPE_GROUPS = [
    [ "General", [[ "http", "HTTP(s)" ], [ "keyword", "HTTP(s) - Keyword" ], [ "port", "TCP Port" ], [ "ping", "Ping" ], [ "dns", "DNS" ], [ "docker", "Docker Container" ], [ "system-service", "System Service" ], [ "pm2", "PM2 Process" ], [ "real-browser", "HTTP(s) - Browser Engine" ], [ "websocket-upgrade", "Websocket Upgrade" ], [ "sftp", "SFTP" ]]],
    [ "Passive", [[ "push", "Push" ], [ "manual", "Manual" ]]],
    [ "Specific", [[ "globalping", "Globalping" ], [ "grpc-keyword", "gRPC(s) - Keyword" ], [ "json-query", "HTTP(s) - Json Query" ], [ "kafka-producer", "Kafka Producer" ], [ "mqtt", "MQTT" ], [ "ntp", "NTP" ], [ "rabbitmq", "RabbitMQ" ], [ "sip-options", "SIP Options Ping" ], [ "smtp", "SMTP" ], [ "snmp", "SNMP" ], [ "tailscale-ping", "Tailscale Ping" ]]],
    [ "Database", [[ "sqlserver", "Microsoft SQL Server" ], [ "mongodb", "MongoDB" ], [ "mysql", "MySQL/MariaDB" ], [ "oracledb", "Oracle Database" ], [ "postgres", "PostgreSQL" ], [ "radius", "Radius" ], [ "redis", "Redis" ]]],
    [ "Game", [[ "gamedig", "GameDig" ], [ "steam", "Steam Game Server" ]]],
];

const HTTP = [ "http", "keyword", "json-query" ];
const WEB = [ ...HTTP, "real-browser", "websocket-upgrade" ];
const DB = [ "sqlserver", "postgres", "mysql", "oracledb", "redis", "mongodb" ];
const HOST = [ "port", "ping", "dns", "steam", "gamedig", "mqtt", "radius", "tailscale-ping", "smtp", "snmp", "sip-options", "sftp", "ntp", "globalping" ];
const PORT = [ "port", "dns", "steam", "gamedig", "mqtt", "radius", "smtp", "snmp", "sip-options", "sftp", "ntp", "globalping" ];
const TIMEOUT = [ ...HTTP, "ping", "rabbitmq", "snmp", "websocket-upgrade", "kafka-producer" ];

const auth = (method) => (m) => m.authMethod === method;
const gp = (subtype) => (m) => m.type !== "globalping" || m.subtype === subtype;

/**
 * Field definition
 * @param {string} key monitor property ("a.b" = nested)
 * @param {string} label label
 * @param {string} input text | number | bool | select | textarea | password | list
 * @param {string[]|null} types monitor types, null = every type
 * @param {object} extra min, max, def, options, show(ctx), tpl
 * @returns {object} field
 */
const f = (key, label, input, types = null, extra = {}) => ({ key, label, input, types, ...extra });
const o = (...values) => values.map((v) => (Array.isArray(v) ? v : [ v, v ]));

export const FIELDS = [
    // common
    f("interval", "ช่วงเวลาทดสอบ / Interval (s)", "number", null, { min: 1, def: 60 }),
    f("maxretries", "จำนวนครั้งที่ลองใหม่ / Retries", "number", null, { min: 0, def: 3 }),
    f("retryInterval", "ช่วงห่างลองใหม่ / Retry interval (s)", "number", null, { min: 1, def: 60 }),
    f("resendInterval", "ส่งแจ้งเตือนซ้ำทุก X ครั้ง (0 = ปิด)", "number", null, { min: 0, def: 2 }),
    f("ackEnabled", "Telegram Acknowledge หยุดการส่งซ้ำ", "bool", null, { def: true }),
    f("upsideDown", "โหมดสลับ / Upside down", "bool", null, { def: false }),
    f("domainExpiryNotification", "Domain Name Expiry Notification", "bool", null, { def: false }),
    f("description", "รายละเอียด (เขียนทับ)", "text", null, { tpl: true }),
    f("timeout", "Timeout (s)", "number", TIMEOUT, { min: 1, def: 48 }),

    // address
    f("subtype", "Globalping subtype", "select", [ "globalping" ], { options: o("ping", "http", "dns"), def: "ping" }),
    f("url", "URL", "text", [ ...WEB, "globalping" ], { tpl: true, def: "http://{hostname}", show: gp("http") }),
    f("hostname", "Hostname", "text", HOST, { tpl: true, def: "{hostname}" }),
    f("port", "Port", "number", PORT, { min: 0, max: 65535 }),
    f("location", "Location", "text", [ "globalping" ], { def: "world" }),
    f("protocol", "Protocol", "select", [ "globalping" ], { options: o("ICMP", "TCP", "UDP", "HTTP", "HTTPS", "HTTP2") }),

    // ping
    f("ping_count", "Max Packets", "number", [ "ping", "globalping" ], { min: 1, max: 100, def: 1, show: gp("ping") }),
    f("ping_numeric", "Numeric Output", "bool", [ "ping" ], { def: true }),
    f("packetSize", "Packet Size", "number", [ "ping" ], { min: 1, max: 65500, def: 56 }),
    f("ping_per_request_timeout", "Per-Ping Timeout (s)", "number", [ "ping" ], { min: 1, max: 60, def: 2 }),

    // snmp
    f("radiusPassword", "Community String / Password", "password", [ "snmp", "radius", "mysql" ]),
    f("snmpOid", "OID", "text", [ "snmp" ], { def: "1.3.6.1.2.1.1.1.0" }),
    f("snmpVersion", "SNMP Version", "select", [ "snmp" ], { options: o("1", "2c", "3"), def: "2c" }),
    f("snmpV3Username", "SNMPv3 Username", "text", [ "snmp" ], { show: (m) => m.snmpVersion === "3" }),
    f("jsonPath", "JSON Query", "text", [ "snmp", "json-query", "mongodb", "mqtt", "globalping" ], { def: "$" }),
    f("jsonPathOperator", "Condition", "select", [ "snmp", "json-query", "globalping" ], { options: o("==", "!=", "<", "<=", ">", ">=", "contains"), def: "contains" }),
    f("expectedValue", "Expected Value", "text", [ "snmp", "json-query", "mongodb", "mqtt", "globalping" ]),

    // http family
    f("method", "Method", "select", [ ...HTTP, "globalping" ], { options: o("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"), def: "GET", show: gp("http") }),
    f("keyword", "Keyword", "text", [ "keyword", "grpc-keyword", "globalping" ]),
    f("invertKeyword", "Invert keyword", "bool", [ "keyword", "grpc-keyword" ], { def: false }),
    f("accepted_statuscodes", "Accepted status codes (คั่นด้วย ,)", "list", [ ...HTTP, "grpc-keyword", "websocket-upgrade", "globalping" ], { def: "200-299", show: gp("http") }),
    f("maxredirects", "Max redirects", "number", [ ...HTTP, "grpc-keyword" ], { min: 0, def: 10 }),
    f("ignoreTls", "Ignore TLS/SSL errors", "bool", [ ...HTTP, "redis", "globalping" ], { def: false }),
    f("expiryNotification", "Certificate expiry notification", "bool", [ ...HTTP, "globalping" ], { def: false }),
    f("cacheBust", "Cache bust", "bool", [ ...HTTP, "globalping" ], { def: false }),
    f("retryOnlyOnStatusCodeFailure", "Retry only on status code failure", "bool", [ "json-query" ], { def: false }),
    f("saveResponse", "Save response", "bool", HTTP, { def: false }),
    f("saveErrorResponse", "Save error response", "bool", HTTP, { def: true }),
    f("responseMaxLength", "Response max length", "number", HTTP, { min: 0, def: 1024 }),
    f("ipFamily", "IP family", "select", [ ...HTTP, "grpc-keyword", "globalping" ], { options: o([ null, "Auto" ], [ "ipv4", "IPv4" ], [ "ipv6", "IPv6" ]), def: null }),
    f("proxyId", "Proxy", "select", HTTP, { source: "proxy", def: null }),
    f("httpBodyEncoding", "Body encoding", "select", HTTP, { options: o("json", "form", "xml"), def: "json" }),
    f("body", "Body", "textarea", HTTP),
    f("headers", "Headers (JSON)", "textarea", [ ...HTTP, "websocket-upgrade", "globalping" ], { json: true, show: gp("http") }),
    f("authMethod", "Authentication", "select", [ ...HTTP, "websocket-upgrade", "globalping" ], { options: o([ null, "None" ], "basic", "bearer", "oauth2-cc", "ntlm", "mtls"), def: null, show: gp("http") }),
    f("basic_auth_user", "Auth username", "text", [ ...HTTP, "websocket-upgrade", "globalping", "oracledb" ], { show: (m) => m.type === "oracledb" || [ "basic", "ntlm" ].includes(m.authMethod) }),
    f("basic_auth_pass", "Auth password", "password", [ ...HTTP, "websocket-upgrade", "globalping", "oracledb" ], { show: (m) => m.type === "oracledb" || [ "basic", "ntlm" ].includes(m.authMethod) }),
    f("authDomain", "NTLM domain", "text", HTTP, { show: auth("ntlm") }),
    f("authWorkstation", "NTLM workstation", "text", HTTP, { show: auth("ntlm") }),
    f("bearer_token", "Bearer token", "password", [ ...HTTP, "websocket-upgrade", "globalping" ], { show: auth("bearer") }),
    f("oauth_auth_method", "OAuth method", "select", [ ...HTTP, "websocket-upgrade", "globalping" ], { options: o("client_secret_basic", "client_secret_post"), def: "client_secret_basic", show: auth("oauth2-cc") }),
    f("oauth_token_url", "OAuth token URL", "text", [ ...HTTP, "websocket-upgrade", "globalping" ], { show: auth("oauth2-cc") }),
    f("oauth_client_id", "OAuth client ID", "text", [ ...HTTP, "websocket-upgrade", "globalping" ], { show: auth("oauth2-cc") }),
    f("oauth_client_secret", "OAuth client secret", "password", [ ...HTTP, "websocket-upgrade", "globalping" ], { show: auth("oauth2-cc") }),
    f("oauth_scopes", "OAuth scopes", "text", [ ...HTTP, "websocket-upgrade", "globalping" ], { show: auth("oauth2-cc") }),
    f("oauth_audience", "OAuth audience", "text", [ ...HTTP, "websocket-upgrade", "globalping" ], { show: auth("oauth2-cc") }),
    f("tlsCert", "TLS cert", "textarea", [ ...HTTP, "websocket-upgrade" ], { show: auth("mtls") }),
    f("tlsKey", "TLS key", "textarea", [ ...HTTP, "websocket-upgrade" ], { show: auth("mtls") }),
    f("tlsCa", "TLS CA", "textarea", [ ...HTTP, "websocket-upgrade" ], { show: auth("mtls") }),
    f("wsSubprotocol", "WS subprotocol", "text", [ "websocket-upgrade" ]),
    f("wsIgnoreSecWebsocketAcceptHeader", "Ignore Sec-WebSocket-Accept", "bool", [ "websocket-upgrade" ], { def: false }),
    f("remote_browser", "Remote browser", "select", [ "real-browser" ], { source: "browser", def: null }),
    f("screenshot_delay", "Screenshot delay (ms)", "number", [ "real-browser" ], { min: 0, def: 0 }),

    // dns
    f("dns_resolve_server", "Resolver server", "text", [ "dns", "globalping" ], { def: "1.1.1.1", show: (m) => m.type === "dns" || [ "dns", "http" ].includes(m.subtype) }),
    f("dns_resolve_type", "Record type", "select", [ "dns", "globalping" ], { options: o("A", "AAAA", "CAA", "CNAME", "MX", "NS", "PTR", "SOA", "SRV", "TXT"), def: "A", show: gp("dns") }),

    // docker / services
    f("docker_container", "Container name / ID", "text", [ "docker" ], { tpl: true }),
    f("docker_host", "Docker host", "select", [ "docker" ], { source: "docker", def: null }),
    f("system_service_name", "Service / process name", "text", [ "system-service", "pm2" ], { tpl: true }),
    f("manual_status", "Manual status", "select", [ "manual" ], { options: [[ 1, "Up" ], [ 0, "Down" ]], def: 1 }),

    // database
    f("databaseConnectionString", "Connection string", "text", DB, { tpl: true }),
    f("databaseQuery", "Query / command", "textarea", [ "sqlserver", "postgres", "mysql", "oracledb", "mongodb" ]),

    // mqtt
    f("mqttUsername", "MQTT username", "text", [ "mqtt" ]),
    f("mqttPassword", "MQTT password", "password", [ "mqtt" ]),
    f("mqttTopic", "MQTT topic", "text", [ "mqtt" ], { tpl: true }),
    f("mqttWebsocketPath", "MQTT websocket path", "text", [ "mqtt" ]),
    f("mqttCheckType", "MQTT check type", "select", [ "mqtt" ], { options: o("keyword", "json-query"), def: "keyword" }),
    f("mqttSuccessMessage", "MQTT success message", "text", [ "mqtt" ], { show: (m) => m.mqttCheckType === "keyword" }),

    // grpc
    f("grpcUrl", "gRPC URL", "text", [ "grpc-keyword" ], { tpl: true }),
    f("grpcEnableTls", "gRPC TLS", "bool", [ "grpc-keyword" ], { def: false }),
    f("grpcServiceName", "gRPC service", "text", [ "grpc-keyword" ]),
    f("grpcMethod", "gRPC method", "text", [ "grpc-keyword" ]),
    f("grpcProtobuf", "Protobuf", "textarea", [ "grpc-keyword" ]),
    f("grpcBody", "gRPC body", "textarea", [ "grpc-keyword" ]),

    // radius
    f("radiusUsername", "Radius username", "text", [ "radius" ]),
    f("radiusSecret", "Radius secret", "password", [ "radius" ]),
    f("radiusCalledStationId", "Called station ID", "text", [ "radius" ]),
    f("radiusCallingStationId", "Calling station ID", "text", [ "radius" ]),

    // kafka / rabbitmq
    f("kafkaProducerBrokers", "Kafka brokers (คั่นด้วย ,)", "list", [ "kafka-producer" ]),
    f("kafkaProducerTopic", "Kafka topic", "text", [ "kafka-producer" ]),
    f("kafkaProducerMessage", "Kafka message", "text", [ "kafka-producer" ]),
    f("kafkaProducerSsl", "Kafka SSL", "bool", [ "kafka-producer" ], { def: false }),
    f("kafkaProducerAllowAutoTopicCreation", "Auto create topic", "bool", [ "kafka-producer" ], { def: false }),
    f("kafkaProducerSaslOptions.mechanism", "SASL mechanism", "select", [ "kafka-producer" ], { options: o("None", "plain", "scram-sha-256", "scram-sha-512"), def: "None" }),
    f("kafkaProducerSaslOptions.username", "SASL username", "text", [ "kafka-producer" ]),
    f("kafkaProducerSaslOptions.password", "SASL password", "password", [ "kafka-producer" ]),
    f("rabbitmqNodes", "RabbitMQ nodes (คั่นด้วย ,)", "list", [ "rabbitmq" ]),
    f("rabbitmqUsername", "RabbitMQ username", "text", [ "rabbitmq" ]),
    f("rabbitmqPassword", "RabbitMQ password", "password", [ "rabbitmq" ]),

    // other
    f("smtpSecurity", "SMTP security", "select", [ "smtp" ], { options: o([ null, "Auto" ], "secure", "nostarttls", "starttls"), def: null }),
    f("sshUsername", "SSH username", "text", [ "sftp" ]),
    f("sshAuthMethod", "SSH auth", "select", [ "sftp" ], { options: o("password", "privateKey"), def: "password" }),
    f("sshPassword", "SSH password", "password", [ "sftp" ], { show: (m) => m.sshAuthMethod !== "privateKey" }),
    f("sshPrivateKey", "SSH private key", "textarea", [ "sftp" ], { show: (m) => m.sshAuthMethod === "privateKey" }),
    f("sshPassphrase", "SSH passphrase", "password", [ "sftp" ], { show: (m) => m.sshAuthMethod === "privateKey" }),
    f("sftpPath", "SFTP path", "text", [ "sftp" ]),
    f("ntpStratumThreshold", "NTP stratum threshold", "number", [ "ntp" ], { min: 1, max: 15, def: 5 }),
    f("ntpTimeOffsetThreshold", "NTP offset threshold (ms)", "number", [ "ntp" ], { min: 1, def: 1000 }),
    f("ntpRootDispersionThreshold", "NTP root dispersion (ms)", "number", [ "ntp" ], { min: 1, def: 500 }),
    f("game", "Game ID (GameDig)", "text", [ "gamedig" ]),
    f("gamedigGivenPortOnly", "GameDig: given port only", "bool", [ "gamedig" ], { def: true }),
    f("gamedigToken", "GameDig token", "password", [ "gamedig" ]),
];

/** Settings that must be present after changing a monitor to the type */
export const REQUIRED = {
    http: [ "url" ], keyword: [ "url", "keyword" ], "json-query": [ "url", "jsonPath", "expectedValue" ],
    "real-browser": [ "url" ], "websocket-upgrade": [ "url" ],
    port: [ "hostname", "port" ], ping: [ "hostname" ], dns: [ "hostname", "dns_resolve_server", "port" ],
    docker: [ "docker_container", "docker_host" ], "system-service": [ "system_service_name" ], pm2: [ "system_service_name" ],
    sftp: [ "hostname", "port", "sshUsername" ], push: [], manual: [], globalping: [ "location" ],
    "grpc-keyword": [ "grpcUrl", "keyword", "grpcServiceName", "grpcMethod" ],
    "kafka-producer": [ "kafkaProducerBrokers", "kafkaProducerTopic", "kafkaProducerMessage" ],
    mqtt: [ "hostname", "port", "mqttTopic" ], ntp: [ "hostname", "port" ], rabbitmq: [ "rabbitmqNodes", "rabbitmqUsername", "rabbitmqPassword" ],
    "sip-options": [ "hostname", "port" ], smtp: [ "hostname", "port" ], snmp: [ "hostname", "port", "radiusPassword", "snmpOid" ], "tailscale-ping": [ "hostname" ],
    sqlserver: [ "databaseConnectionString" ], mongodb: [ "databaseConnectionString" ], mysql: [ "databaseConnectionString" ],
    oracledb: [ "databaseConnectionString", "basic_auth_user", "basic_auth_pass" ], postgres: [ "databaseConnectionString" ], redis: [ "databaseConnectionString" ],
    radius: [ "hostname", "port", "radiusUsername", "radiusPassword", "radiusSecret" ],
    gamedig: [ "hostname", "port", "game" ], steam: [ "hostname", "port" ],
};

const DEFAULT_PORT = { dns: 53, radius: 1812, snmp: 161, ntp: 123, sftp: 22, smtp: 25, "sip-options": 5060 };

const empty = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || v === "http://" || v === "https://";

const get = (obj, key) => key.split(".").reduce((x, k) => x?.[k], obj);

const set = (obj, key, value) => {
    const [ head, tail ] = key.split(".");
    obj[head] = tail ? { ...(obj[head] || {}), [tail]: value } : value;
};

/**
 * Is the field part of the form for this monitor?
 * @param {object} field field
 * @param {object} ctx monitor (with new values)
 * @returns {boolean} visible
 */
export function isVisible(field, ctx) {
    return (!field.types || field.types.includes(ctx.type)) && (!field.show || field.show(ctx));
}

/**
 * Work out what must change on one monitor. Pure function.
 * @param {object} monitor current monitor
 * @param {object} spec { type, values, parent, notificationIds, addTagIds, removeTagIds }
 * @returns {object} { patch, next, addTagIds, removeTags, missing, changed }
 */
export function planChanges(monitor, spec) {
    const next = { ...monitor };
    const converting = Boolean(spec.type) && spec.type !== monitor.type;
    if (converting) {
        next.type = spec.type;
        next.conditions = [];
        if (next.type === "globalping" && !next.subtype) {
            next.subtype = "ping";
        }
    }

    for (const [ key, raw ] of Object.entries(spec.values)) {
        const field = FIELDS.find((x) => x.key === key);
        let value = raw;
        if (field.tpl && typeof raw === "string") {
            // function replacement: "$" in a name must stay literal
            value = raw.replace(/\{(name|hostname|ip)\}/g, (_, k) => (k === "name" ? monitor.name : monitor.hostname) || "");
        }
        set(next, key, value);
    }

    if (converting) {
        // fill what the new type needs, without overwriting existing values
        for (const field of FIELDS) {
            if (field.def !== undefined && field.def !== null && !field.tpl && field.types && isVisible(field, next) && empty(get(next, field.key))) {
                set(next, field.key, field.input === "list" ? [ field.def ] : field.def);
            }
        }
        if (DEFAULT_PORT[next.type] && (empty(next.port) || Object.values(DEFAULT_PORT).includes(Number(monitor.port))) && !("port" in spec.values)) {
            next.port = DEFAULT_PORT[next.type];
        }
        if (next.type === "websocket-upgrade" && !("accepted_statuscodes" in spec.values)) {
            next.accepted_statuscodes = [ "1000" ];
        }
        if (next.type === "ntp" && !("interval" in spec.values)) {
            next.interval = 300;
        }
        if (next.type === "push" && !next.pushToken) {
            next.pushToken = randomToken(32);
        }
    }

    if (spec.parent !== undefined) {
        next.parent = spec.parent;
    }

    const have = monitor.notificationIDList || {};
    const newNotifications = spec.notificationIds.filter((id) => !have[id]);
    if (newNotifications.length) {
        // server replaces the whole list, so send existing + new
        next.notificationIDList = { ...have };
        for (const id of newNotifications) {
            next.notificationIDList[id] = true;
        }
    }

    const patch = {};
    for (const key of Object.keys(next)) {
        if (JSON.stringify(next[key] ?? null) !== JSON.stringify(monitor[key] ?? null)) {
            patch[key] = next[key];
        }
    }

    const tags = monitor.tags || [];
    const haveTags = new Set(tags.map((t) => t.tag_id));
    const addTagIds = spec.addTagIds.filter((id) => !haveTags.has(id));
    const removeTags = tags.filter((t) => spec.removeTagIds.includes(t.tag_id));
    const missing = converting ? (REQUIRED[next.type] || []).filter((k) => empty(get(next, k))) : [];

    return { patch, next, addTagIds, removeTags, missing, changed: Object.keys(patch).length > 0 || addTagIds.length > 0 || removeTags.length > 0 };
}

/**
 * Random token for push monitors
 * @param {number} length length
 * @returns {string} token
 */
function randomToken(length) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    return Array.from(crypto.getRandomValues(new Uint32Array(length)), (n) => chars[n % chars.length]).join("");
}
