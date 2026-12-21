package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
)

type source struct {
	Title      string `json:"title"`
	URL        string `json:"url"`
	AccessedAt string `json:"accessedAt"`
}

type context struct {
	Distribution string `json:"distribution"`
	Release      string `json:"release"`
	Stream       string `json:"stream"`
	Provider     string `json:"provider"`
	Plan         string `json:"plan"`
	Build        string `json:"build"`
	Repository   string `json:"repository"`
	Architecture string `json:"architecture"`
	Entitlement  string `json:"entitlement"`
}

type query struct {
	Purl    string  `json:"purl"`
	Version string  `json:"version"`
	AsOf    *string `json:"asOf"`
	Context context `json:"context"`
}

type snapshot struct {
	Source        string  `json:"source"`
	Version       *string `json:"version"`
	ContentDigest *string `json:"contentDigest"`
}

type advisory struct {
	ID  string `json:"id"`
	URL string `json:"url"`
}

type fix struct {
	ID         string   `json:"id"`
	Layer      string   `json:"layer"`
	Build      string   `json:"build"`
	Advisory   advisory `json:"advisory"`
	Conditions []string `json:"conditions"`
	Sources    []source `json:"sources"`
}

type layer struct {
	Layer      string   `json:"layer"`
	Status     string   `json:"status"`
	Conditions []string `json:"conditions"`
	Sources    []source `json:"sources"`
	Claims     []string `json:"claims"`
	Fixes      []fix    `json:"fixes"`
}

type document struct {
	SchemaVersion string   `json:"schemaVersion"`
	Query         query    `json:"query"`
	Snapshot      snapshot `json:"snapshot"`
	Layers        []layer  `json:"layers"`
}

type expected struct {
	SchemaVersion      string            `json:"schemaVersion"`
	Query              query             `json:"query"`
	Snapshot           snapshot          `json:"snapshot"`
	LayerCount         int               `json:"layerCount"`
	Layers             map[string]string `json:"layers"`
	LayerFields        []string          `json:"layerFields"`
	FixCount           int               `json:"fixCount"`
	AdvisoryID         string            `json:"advisoryId"`
	ContextEntitlement string            `json:"contextEntitlement"`
}

func read(path string, value any) {
	raw, err := os.ReadFile(path)
	if err != nil {
		panic(err)
	}
	if err := json.Unmarshal(raw, value); err != nil {
		panic(err)
	}
}

func main() {
	dir := "."
	if len(os.Args) > 1 {
		dir = os.Args[1]
	}
	var doc document
	var exp expected
	read(filepath.Join(dir, "positive.json"), &doc)
	read(filepath.Join(dir, "expected.json"), &exp)
	if doc.SchemaVersion != exp.SchemaVersion || !reflect.DeepEqual(doc.Query, exp.Query) ||
		!reflect.DeepEqual(doc.Snapshot, exp.Snapshot) || len(doc.Layers) != exp.LayerCount ||
		doc.Query.Context.Entitlement != exp.ContextEntitlement {
		fmt.Fprintln(os.Stderr, "support-context Go reader mismatch")
		os.Exit(1)
	}
	fixCount := 0
	advisoryID := ""
	for _, item := range doc.Layers {
		if item.Status != exp.Layers[item.Layer] {
			fmt.Fprintln(os.Stderr, "support-context Go reader layer mismatch", item.Layer)
			os.Exit(1)
		}
		if len(item.Fixes) > 0 {
			fixCount += len(item.Fixes)
			advisoryID = item.Fixes[0].Advisory.ID
		}
	}
	if fixCount != exp.FixCount || (exp.FixCount > 0 && advisoryID != exp.AdvisoryID) {
		fmt.Fprintln(os.Stderr, "support-context Go reader fix mismatch")
		os.Exit(1)
	}
	fmt.Println("ok support-context go")
}
