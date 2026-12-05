<template>
    <div class="network-details container-fluid">
        <div class="mb-3">
            <router-link :to="{ path: '/network', query: $route.query }" class="btn btn-normal">
                <span aria-hidden="true">←</span>
                {{ backLabel }}
            </router-link>
        </div>

        <div class="details-wrap">
            <!-- Reuses the stock monitor details page (reads $route.params.id); :key re-mounts it when the id changes -->
            <Details :key="$route.params.id" />
        </div>
    </div>
</template>

<script>
import Details from "./Details.vue";

export default {
    components: { Details },

    computed: {
        backLabel() {
            const loc = (this.$i18n && this.$i18n.locale) || "en";
            return String(loc).toLowerCase().startsWith("th") ? "กลับไปแดชบอร์ดเครือข่าย" : "Back to Network Dashboard";
        },
    },
};
</script>

<style scoped>
.network-details {
    padding-left: 1.5rem;
    padding-right: 1.5rem;
    padding-bottom: 2rem;
}

.details-wrap {
    max-width: 1400px;
}
</style>
