import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

const ALLOWED_ORDER_STATUSES = new Set([
  "Placed",
  "Confirmed",
  "Preparing",
  "Packed",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
]);

const ALLOWED_RIDER_STATUSES = new Set(["available", "busy", "offline"]);

const jsonResponse = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders,
      ...(init.headers ?? {}),
    },
  });

const getProjectUrl = () => Deno.env.get("SUPABASE_URL") ?? "";
const getServiceRoleKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const getAnonKey = () => Deno.env.get("SUPABASE_ANON_KEY") ?? "";

const createServiceClient = () => {
  const url = getProjectUrl();
  const key = getServiceRoleKey();
  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable");
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
};

const createAuthVerifierClient = (jwt: string) => {
  const url = getProjectUrl();
  const key = getAnonKey() || getServiceRoleKey();
  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL or API key environment variable");
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { Authorization: `Bearer ${jwt}` },
    },
  });
};

const readJsonBody = async (req: Request) => {
  try {
    return await req.json();
  } catch {
    return null;
  }
};

const getAuthToken = (req: Request) => {
  const authHeader = req.headers.get("Authorization") ?? "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : authHeader.trim();
};

type AuthContext = {
  userId: string;
  role: string;
  isManagement: boolean;
  isStaff: boolean;
};

const authenticateRequest = async (req: Request): Promise<AuthContext | Response> => {
  const token = getAuthToken(req);
  if (!token) {
    return jsonResponse({ ok: false, error: "Authorization token is required" }, { status: 401 });
  }

  try {
    const authClient = createAuthVerifierClient(token);
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data?.user) {
      return jsonResponse({ ok: false, error: "Invalid or expired session token" }, { status: 401 });
    }

    const role = String(data.user.app_metadata?.role ?? "").toLowerCase();
    const isManagement = ["admin", "manager", "management"].includes(role);
    const isStaff = ["staff", "rider"].includes(role);

    if (!isManagement && !isStaff) {
      return jsonResponse({ ok: false, error: "Forbidden: management or rider role required" }, { status: 403 });
    }

    return {
      userId: data.user.id,
      role,
      isManagement,
      isStaff,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Authentication verification failed";
    return jsonResponse({ ok: false, error: message }, { status: 401 });
  }
};

const resolveRiderStatus = (status: string | null | undefined) => {
  if (!status) return "offline";
  const normalized = status.toLowerCase();
  if (["available", "online", "ready", "idle"].includes(normalized)) return "available";
  if (["enroute", "assigned", "busy", "on_trip"].includes(normalized)) return "busy";
  if (["paused", "break", "offline"].includes(normalized)) return "offline";
  return normalized;
};

const getStatusColor = (status: string | null | undefined) => {
  switch (resolveRiderStatus(status)) {
    case "available":
      return "green";
    case "busy":
      return "amber";
    case "offline":
      return "gray";
    default:
      return "blue";
  }
};

/**
 * Normalize Edge Function pathnames across Supabase local & cloud gateways:
 * e.g. "/functions/v1/rider-management/riders/123" -> "/riders/123"
 *      "/rider-management/orders/ORD-1/status"    -> "/orders/ORD-1/status"
 */
const normalizeFunctionPath = (pathname: string) => {
  const cleaned = pathname.replace(/\/+$/, "") || "/";
  const stripped = cleaned
    .replace(/^\/functions\/v1\/rider-management(?=\/|$)/, "")
    .replace(/^\/rider-management(?=\/|$)/, "");
  return stripped || "/";
};

type RouteHandler = (req: Request, params: Record<string, string>) => Promise<Response>;

const routes: Record<string, RouteHandler> = {
  "GET /health": async () => {
    return jsonResponse(
      {
        ok: true,
        service: "rider-management",
        timestamp: new Date().toISOString(),
        status: "healthy",
      },
      { status: 200 }
    );
  },

  "GET /riders": async (req) => {
    const auth = await authenticateRequest(req);
    if (auth instanceof Response) return auth;

    try {
      const supabase = createServiceClient();
      let query = supabase
        .from("profiles")
        .select("id, full_name, email, phone, role, status, metadata")
        .in("role", ["staff", "rider"])
        .order("full_name", { ascending: true });

      if (auth.isStaff && !auth.isManagement) {
        query = query.eq("id", auth.userId);
      }

      const { data, error } = await query;
      if (error) {
        return jsonResponse({ ok: false, error: error.message }, { status: 500 });
      }

      const riders = (data ?? []).map((rider) => ({
        id: rider.id,
        name: rider.full_name || rider.email || "Unnamed rider",
        email: rider.email || null,
        phone: rider.phone || null,
        role: rider.role || "staff",
        status: resolveRiderStatus(rider.status),
        color: getStatusColor(rider.status),
        metadata: rider.metadata || {},
      }));

      return jsonResponse({ ok: true, riders }, { status: 200 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return jsonResponse({ ok: false, error: message }, { status: 500 });
    }
  },

  "GET /riders/:id": async (req, params) => {
    const auth = await authenticateRequest(req);
    if (auth instanceof Response) return auth;

    const riderId = params.id;
    if (!riderId) {
      return jsonResponse({ ok: false, error: "Missing rider id" }, { status: 400 });
    }

    if (!auth.isManagement && riderId !== auth.userId) {
      return jsonResponse({ ok: false, error: "Forbidden: cannot inspect another rider" }, { status: 403 });
    }

    try {
      const supabase = createServiceClient();

      const { data: rider, error: riderError } = await supabase
        .from("profiles")
        .select("id, full_name, email, phone, role, status, metadata")
        .eq("id", riderId)
        .single();

      if (riderError) {
        return jsonResponse({ ok: false, error: riderError.message }, { status: 404 });
      }

      const { data: assignments, error: assignmentError } = await supabase
        .from("orders")
        .select("id, customer_name, total_amount, status, created_at, assigned_rider_id, assigned_rider")
        .eq("assigned_rider_id", riderId)
        .order("created_at", { ascending: false });

      if (assignmentError) {
        return jsonResponse({ ok: false, error: assignmentError.message }, { status: 500 });
      }

      return jsonResponse(
        {
          ok: true,
          rider: {
            id: rider.id,
            name: rider.full_name || rider.email || "Unnamed rider",
            email: rider.email || null,
            phone: rider.phone || null,
            role: rider.role || "staff",
            status: resolveRiderStatus(rider.status),
            color: getStatusColor(rider.status),
            metadata: rider.metadata || {},
          },
          assignments: assignments ?? [],
        },
        { status: 200 }
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return jsonResponse({ ok: false, error: message }, { status: 500 });
    }
  },

  "GET /orders": async (req) => {
    const auth = await authenticateRequest(req);
    if (auth instanceof Response) return auth;

    try {
      const supabase = createServiceClient();
      const url = new URL(req.url);
      const status = url.searchParams.get("status");
      const riderId = url.searchParams.get("rider_id");

      let query = supabase.from("orders").select("*");

      if (status) {
        query = query.eq("status", status);
      }

      if (auth.isManagement) {
        if (riderId) {
          query = query.eq("assigned_rider_id", riderId);
        }
      } else {
        query = query.eq("assigned_rider_id", auth.userId);
      }

      const { data, error } = await query.order("created_at", { ascending: false });
      if (error) {
        return jsonResponse({ ok: false, error: error.message }, { status: 500 });
      }

      return jsonResponse({ ok: true, orders: data ?? [] }, { status: 200 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return jsonResponse({ ok: false, error: message }, { status: 500 });
    }
  },

  "POST /orders/:id/status": async (req, params) => {
    const auth = await authenticateRequest(req);
    if (auth instanceof Response) return auth;

    const orderId = params.id;
    if (!orderId) {
      return jsonResponse({ ok: false, error: "Missing order id" }, { status: 400 });
    }

    const payload = (await readJsonBody(req)) as {
      status?: string;
      rider_id?: string;
      payment_status?: string;
      utr?: string;
      note?: string;
    } | null;

    if (!payload || !payload.status) {
      return jsonResponse({ ok: false, error: "Status is required" }, { status: 400 });
    }

    if (!ALLOWED_ORDER_STATUSES.has(payload.status)) {
      return jsonResponse({ ok: false, error: `Invalid order status: ${payload.status}` }, { status: 400 });
    }

    try {
      const supabase = createServiceClient();

      const { data: existingOrder, error: fetchError } = await supabase
        .from("orders")
        .select("id, assigned_rider_id, status, items")
        .eq("id", orderId)
        .single();

      if (fetchError || !existingOrder) {
        return jsonResponse({ ok: false, error: "Order not found" }, { status: 404 });
      }

      if (!auth.isManagement && existingOrder.assigned_rider_id !== auth.userId) {
        return jsonResponse({ ok: false, error: "Forbidden: order is not assigned to you" }, { status: 403 });
      }

      const nowIso = new Date().toISOString();
      const orderItems = Array.isArray(existingOrder.items) ? existingOrder.items : [];

      if (payload.status === "Cancelled" && existingOrder.status !== "Cancelled") {
        for (const item of orderItems) {
          const variantId = item?.variantId as string | undefined;
          const quantity = Number(item?.quantity || 0);
          if (variantId && quantity > 0) {
            const { data: vRow } = await supabase
              .from("product_variants")
              .select("stock")
              .eq("id", variantId)
              .maybeSingle();
            if (vRow) {
              await supabase
                .from("product_variants")
                .update({ stock: Number(vRow.stock || 0) + quantity, updated_at: nowIso })
                .eq("id", variantId);
            }
          }
        }
      }

      const updatePayload: Record<string, string | null> = {
        status: payload.status,
        updated_at: nowIso,
      };

      if (auth.isManagement && payload.rider_id) {
        updatePayload.assigned_rider_id = payload.rider_id;
      }
      if (payload.payment_status) {
        updatePayload.payment_status = payload.payment_status;
        if (payload.payment_status === "Paid") {
          updatePayload.paid_at = nowIso;
        }
      }
      if (payload.utr) {
        updatePayload.utr = payload.utr;
      }
      if (payload.status === "Delivered") {
        updatePayload.delivered_at = nowIso;
      }

      const { data, error } = await supabase
        .from("orders")
        .update(updatePayload)
        .eq("id", orderId)
        .select()
        .single();

      if (error) {
        return jsonResponse({ ok: false, error: error.message }, { status: 500 });
      }

      const effectiveRiderId = payload.rider_id ?? existingOrder.assigned_rider_id;
      if (effectiveRiderId && (payload.status === "Delivered" || payload.status === "Cancelled")) {
        const { count: activeCount } = await supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("assigned_rider_id", effectiveRiderId)
          .neq("id", orderId)
          .not("status", "in", '("Delivered","Cancelled")');

        if ((activeCount ?? 0) === 0) {
          await supabase
            .from("profiles")
            .update({ status: "available", updated_at: nowIso })
            .eq("id", effectiveRiderId)
            .eq("status", "busy");
        }
      }

      await supabase.from("order_events").insert({
        order_id: orderId,
        rider_id: effectiveRiderId ?? auth.userId,
        note: payload.note || `Status updated to ${payload.status}`,
        event_type: payload.status === "Cancelled" ? "order_cancelled" : "status_update",
        created_at: nowIso,
      });

      return jsonResponse({ ok: true, order: data }, { status: 200 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return jsonResponse({ ok: false, error: message }, { status: 500 });
    }
  },

  "POST /riders/:id/assign": async (req, params) => {
    const auth = await authenticateRequest(req);
    if (auth instanceof Response) return auth;
    if (!auth.isManagement) {
      return jsonResponse({ ok: false, error: "Forbidden: management role required" }, { status: 403 });
    }

    const riderId = params.id;
    if (!riderId) {
      return jsonResponse({ ok: false, error: "Missing rider id" }, { status: 400 });
    }

    const payload = (await readJsonBody(req)) as {
      order_id?: string;
    } | null;

    const targetOrderId = payload?.order_id ?? null;
    if (!targetOrderId) {
      return jsonResponse({ ok: false, error: "Order id is required" }, { status: 400 });
    }

    try {
      const supabase = createServiceClient();

      const { data: rider, error: riderError } = await supabase
        .from("profiles")
        .select("id, full_name, email, phone, role")
        .eq("id", riderId)
        .in("role", ["staff", "rider"])
        .single();

      if (riderError || !rider) {
        return jsonResponse({ ok: false, error: "Rider profile not found" }, { status: 404 });
      }

      const { data: existingOrder, error: orderFetchError } = await supabase
        .from("orders")
        .select("id, status")
        .eq("id", targetOrderId)
        .single();

      if (orderFetchError || !existingOrder) {
        return jsonResponse({ ok: false, error: "Order not found" }, { status: 404 });
      }

      const riderDisplay = rider.phone
        ? `${rider.full_name || rider.email || "Rider"} (${rider.phone})`
        : rider.full_name || rider.email || "Assigned Rider";
      const nextStatus = existingOrder.status === "Placed" ? "Confirmed" : existingOrder.status;
      const nowIso = new Date().toISOString();

      const { data, error } = await supabase
        .from("orders")
        .update({
          assigned_rider_id: rider.id,
          assigned_rider: riderDisplay,
          status: nextStatus,
          updated_at: nowIso,
        })
        .eq("id", targetOrderId)
        .select()
        .single();

      if (error) {
        return jsonResponse({ ok: false, error: error.message }, { status: 500 });
      }

      await supabase.from("profiles").update({ status: "busy", updated_at: nowIso }).eq("id", rider.id);
      await supabase.from("order_events").insert({
        order_id: targetOrderId,
        rider_id: rider.id,
        event_type: "rider_assigned",
        note: `Assigned to ${riderDisplay}`,
        created_at: nowIso,
      });

      return jsonResponse(
        {
          ok: true,
          message: "Order assigned to rider successfully",
          order: data,
        },
        { status: 200 }
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return jsonResponse({ ok: false, error: message }, { status: 500 });
    }
  },

  "POST /riders/:id/status": async (req, params) => {
    const auth = await authenticateRequest(req);
    if (auth instanceof Response) return auth;

    const riderId = params.id;
    if (!riderId) {
      return jsonResponse({ ok: false, error: "Missing rider id" }, { status: 400 });
    }

    if (!auth.isManagement && riderId !== auth.userId) {
      return jsonResponse({ ok: false, error: "Forbidden: cannot update another rider status" }, { status: 403 });
    }

    const payload = (await readJsonBody(req)) as { status?: string } | null;
    const normalized = resolveRiderStatus(payload?.status);
    if (!payload?.status || !ALLOWED_RIDER_STATUSES.has(normalized)) {
      return jsonResponse(
        { ok: false, error: "Valid status is required (available, busy, offline)" },
        { status: 400 }
      );
    }

    try {
      const supabase = createServiceClient();
      const { data, error } = await supabase
        .from("profiles")
        .update({ status: normalized, updated_at: new Date().toISOString() })
        .eq("id", riderId)
        .select("id, status")
        .single();

      if (error) {
        return jsonResponse({ ok: false, error: error.message }, { status: 500 });
      }

      return jsonResponse(
        {
          ok: true,
          rider: {
            id: data.id,
            status: resolveRiderStatus(data.status),
            color: getStatusColor(data.status),
          },
        },
        { status: 200 }
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return jsonResponse({ ok: false, error: message }, { status: 500 });
    }
  },

  "GET /summary": async (req) => {
    const auth = await authenticateRequest(req);
    if (auth instanceof Response) return auth;
    if (!auth.isManagement) {
      return jsonResponse({ ok: false, error: "Forbidden: management role required" }, { status: 403 });
    }

    try {
      const supabase = createServiceClient();

      const statusList = Array.from(ALLOWED_ORDER_STATUSES);
      const [{ data: ridersData, error: ridersError }, ...orderCounts] = await Promise.all([
        supabase.from("profiles").select("id, status, role").in("role", ["staff", "rider"]),
        ...statusList.map((st) =>
          supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", st)
        ),
      ]);

      const countError = orderCounts.find((r) => r.error)?.error;
      if (ridersError || countError) {
        return jsonResponse(
          {
            ok: false,
            error: ridersError?.message ?? countError?.message ?? "Failed to retrieve summary",
          },
          { status: 500 }
        );
      }

      const riderSummary = (ridersData ?? []).reduce(
        (acc, rider) => {
          const status = resolveRiderStatus(rider.status);
          acc[status] = (acc[status] ?? 0) + 1;
          return acc;
        },
        {} as Record<string, number>
      );

      const orderSummary = statusList.reduce(
        (acc, statusKey, idx) => {
          const cnt = orderCounts[idx]?.count ?? 0;
          if (cnt > 0) acc[statusKey] = cnt;
          return acc;
        },
        {} as Record<string, number>
      );

      return jsonResponse(
        {
          ok: true,
          summary: {
            riders: riderSummary,
            orders: orderSummary,
            generated_at: new Date().toISOString(),
          },
        },
        { status: 200 }
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return jsonResponse({ ok: false, error: message }, { status: 500 });
    }
  },
};

const matchRoute = (method: string, pathname: string): { handler: RouteHandler; params: Record<string, string> } | null => {
  const targetSegments = pathname.split("/").filter(Boolean);

  for (const [key, handler] of Object.entries(routes)) {
    const [routeMethod, pattern] = key.split(" ");
    if (routeMethod !== method) continue;

    const patternSegments = pattern.split("/").filter(Boolean);
    if (patternSegments.length !== targetSegments.length) continue;

    const params: Record<string, string> = {};
    let matched = true;

    for (let i = 0; i < patternSegments.length; i += 1) {
      const pat = patternSegments[i];
      const seg = targetSegments[i];
      if (pat.startsWith(":")) {
        params[pat.slice(1)] = decodeURIComponent(seg);
      } else if (pat !== seg) {
        matched = false;
        break;
      }
    }

    if (matched) {
      return { handler, params };
    }
  }

  return null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(req.url);
  const normalizedPath = normalizeFunctionPath(url.pathname);
  const match = matchRoute(req.method.toUpperCase(), normalizedPath);

  if (!match) {
    return jsonResponse(
      {
        ok: false,
        error: `No route found for ${req.method.toUpperCase()} ${normalizedPath}`,
      },
      { status: 404 }
    );
  }

  try {
    return await match.handler(req, match.params);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return jsonResponse({ ok: false, error: message }, { status: 500 });
  }
});
